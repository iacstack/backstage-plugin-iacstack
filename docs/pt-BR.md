# IaC Stack no Backstage

[English](../README.md) · [Jornada da squad](#pedir-e-acompanhar) · [Configuração da plataforma](#configurar-o-destino) · [Atualização e recuperação](#preparar-a-atualização-do-host)

## v0.5.0 em desenvolvimento

O IaC Stack permite pedir infraestrutura a partir de um catálogo aprovado e acompanhar cada recurso no Backstage. A plataforma configura os destinos. O Controller executa o trabalho. **A 0.5.0 ainda não foi lançada.** O host oficial continua bloqueado pela compatibilidade e segurança do Router, sem dispensa.

### O que muda desde a 0.4

A 0.4 já oferecia **Minhas solicitações**, recibos e histórico por grupo. Na 0.5, a confirmação de um pedido rastreado registra o ID e reserva nomes e caminhos antes de enviar a tarefa. O acesso ao pedido independe da visão da frota. O portal usa as rotas do host e mostra separadamente o recibo, a revisão Git e as observações de cada recurso. Os fluxos antigos acompanhados apenas por tarefa mantêm esse limite.

### Pedir e acompanhar

1. Entre em **IaC Stack**. Com acesso ao histórico, você pode começar em **Minhas solicitações**. Abra **Catálogo de infraestrutura**, selecione a oferta ou o Golden Path, confira a versão, o responsável e o destino e preencha o formulário.
2. Clique em **Revisar arquivos**. Confira os nomes, os caminhos e cada YAML. Para Git, escolha **Enviar para revisão**, confira o destino na caixa de diálogo e clique uma vez em **Confirmar envio**. Se precisar corrigir algo, cancele e refaça a prévia.
3. Guarde o ID e abra **Minhas solicitações**. Consulte seu histórico ou o de um grupo autorizado. Abra o pedido para ver os horários, o **Histórico de entrega** e cada recurso. **Atualizar** consulta o andamento sem reenviar a solicitação.

| O que aparece | Como interpretar e agir |
| --- | --- |
| Registro ou tarefa na fila | O pedido já tem ID. Em caso de demora, procure esse ID e peça à plataforma que confira a fila. |
| **PR criado** ou **MR criado** | Leia a origem e o horário. **Verificado pela integração do repositório** indica conferência independente. **Informado pelo fluxo autorizado** registra a declaração do template. Use **Ver PR** ou **Ver MR** se houver um link validado. |
| **Tarefa concluída** sem confirmação, falha ou resultado incerto | Peça à plataforma que confira a tarefa original e o destino. Não reenvie. Só refaça a prévia se houver confirmação de recusa antes do envio. |
| Sem informação de merge ou sincronização | Siga a revisão e a entrega da organização. Esses sinais são opcionais no portal. O Controller pode mostrar progresso por outra evidência que vincule o pedido a cada objeto admitido. |
| Plano pendente | Peça a um revisor independente que confira a tentativa, o plano, a validade e a evidência em **Revisões**. Aprovar o PR ou MR não aprova o plano. |

O link da tarefa do fluxo exige que o autor ainda possa ler a tarefa correspondente. O recibo continua acessível a quem pode ler o pedido. A tela ativa costuma atualizar a cada 12 segundos, aumenta o intervalo após falhas e pausa quando está oculta ou o resultado é final. Uma observação com cinco minutos fica desatualizada.

### Configurar o destino

Escolha **um modo por destino Git rastreado**. A squad usa o mesmo formulário. Se houver falha, o plugin mantém a rota escolhida. As credenciais permanecem no backend.

| Modo | Exemplo no catálogo | Responsabilidade da plataforma |
| --- | --- | --- |
| Integração do repositório | `web-github` com `provider: github` abre PR. `mobile-gitlab` com `provider: gitlab` abre MR. | Instalar os [módulos opcionais](scm.md#migrating-a-host-to-050), proteger o [template padrão](../examples/golden.yaml) e manter leitura independente do destino. Preservar os leitores dos contratos `registered` existentes. |
| Template próprio autorizado | `payments` usa `delivery: git` e `publishing.contract: scaffolder-flow/v1`, sem `provider`. | Fixar o template e controlar a execução no host. Pode ser GitHub, GitLab ou outro fluxo compatível. O exemplo de Gitea usa a ação da organização, sem adaptador de Gitea no IaC Stack. |

1. Em uma cópia isolada do [catálogo central](../examples/central-catalog.yaml), substitua `destinations` de `platform` pelos destinos do [exemplo de configuração](../examples/authorized-flow.yaml). Preserve uma fonte verificada, os módulos e versões aprovados. O registro do exemplo começa vazio.
2. Para esse ensaio, substitua `grants` pela regra abaixo. Ajuste o usuário, a versão e os destinos permitidos. Conceda `iacstack.consume` e `iacstack.requests.readOwn` na política do host. Para histórico compartilhado, configure também `iacstack.requests.readGroup`, UID imutável e vínculo atual com o grupo.

```yaml
grants:
  - id: checkout
    subject: user:default/ana
    mode: consume
    catalogVersions: [Offering/queue/v1]
    destinations: [web-github, mobile-gitlab, payments]
    history: { own: true, group: false }
```

3. Para o template próprio, coloque `flowPolicies` em [`iacstack.requests`](requests.md#host-migration), ao lado de `tenant`. A política de exemplo está vencida e o digest é ilustrativo. A prévia rastreada deve ser recusada. Verifique o [digest do spec resolvido](scaffolder-flows.md#binding-an-existing-workflow), a revisão, o destino e a validade. O host precisa impedir troca do código e do destino, invocação direta e repetição, além de autorizar a escrita no momento da execução. Marcar os campos como verdadeiros não instala esses controles.
4. Em uma configuração válida de `payments`, um recurso `queue` gera o caminho `infra/lab/payments/queue.yaml`. O template recebe o ID em `ticket`, o repositório em `project`, a branch em `target`, o serviço em `service` e os arquivos em `changes`. Com `dispatchOwner: server`, o backend envia a tarefa. O cliente apenas acompanha o ID, inclusive se a primeira resposta for HTTP 200.

Com as dependências locais instaladas, use a [verificação de configuração sem acesso externo](scaffolder-flows.md#validate-the-overlay-offline). O comando lê o arquivo de ensaio, confere os campos e a política e não dispara uma tarefa.

No [exemplo de recibo](scaffolder-flows.md#check-a-workflow-receipt), a saída autenticada da tarefa correspondente precisa declarar `{"pullRequest":{"created":true}}`. O booleano confirma o relato de criação. Um log, uma URL, um número ou o texto `"true"` não bastam. O link opcional precisa usar HTTPS, o host e caminho previstos e um número válido e coerente. Um link inválido é omitido sem apagar o recibo. A declaração não prova o conteúdo remoto.

Para acompanhar a execução, a plataforma precisa atribuir os arquivos ao objeto admitido e conferir identidade, UID, geração, conteúdo e permissões atuais de leitura. Veja o [contrato de observação independente](scaffolder-flows.md#independent-observations). O acesso ao catálogo por si só não concede acesso ao cluster.

### Limites da validação

- O Scaffolder real executou fluxos com SCM simulados. Os bancos SQLite e PostgreSQL eram locais. Faltam provas no host oficial, com SCM e CD reais, revisão humana e Kind atualizado.
- Os seis caminhos diretos observados em revisões anteriores não validam esta candidata. Os 12 caminhos remotos seguem sem comprovação.
- O ensaio de Composition com Controller 0.9 foi parcial, em envtest separado. O [perfil de laboratório](controller-profiles.md#isolated-linux-lab) usa histórico de execução desativado e conserva os recibos de entrega. Não há suporte geral à 0.9 nem conversão automática de Golden Paths. A opção **Criar intenção** indica entrega direta. Ela fica restrita a destinos exclusivos aprovados e pode iniciar reconciliação imediatamente.

Consulte as [notas da candidata](release-0.5.0.md) e os [limites do Router](backstage-050.md#dependency-and-acceptance-limits).

### Experimentar localmente

Use Node 24 a partir da 24.15, npm e Chromium instalado. Na raiz do projeto, ajuste o caminho do navegador e execute os comandos em uma cópia isolada.

```sh
npm ci --ignore-scripts
npm run build
CHROME=/usr/bin/chromium node lab/requests-browser.mjs
CHROME=/usr/bin/chromium node lab/composition.mjs
UX_LAB=1 CAPTURE=/tmp/iacstack-ux CHROME=/usr/bin/chromium node --import tsx demo/server.ts
```

Os testes usam dados locais. O último abre o aplicativo Backstage na rota `/iacstack`, salva capturas e encerra o servidor. Esse ensaio não demonstra login, publicação Git, admissão ou execução em cluster reais.

### Preparar a atualização do host

**0.4 → 0.5 exige parada coordenada.** Mesmo com migrações desabilitadas, processos antigos conseguem abrir o banco novo. O bloqueio de migração e a configuração de escrita do novo backend não isolam os processos antigos.

1. **Teste a recuperação.** Registre o tenant, as versões, os templates, as configurações, os leitores e os IDs de pedidos em andamento. Faça um backup consistente. Restaure em banco isolado sem envio de tarefas nem acesso externo. Compare as migrações, as contagens, os recibos e o histórico de pedidos conhecidos. Se a restauração falhar, interrompa o ensaio.
2. **Interrompa as escritas.** Bloqueie envios e confirmações, drene a fila e identifique cada tarefa em andamento. Pare **todos** os processos antigos capazes de escrever, inclusive réplicas, workers do Scaffolder, rotinas agendadas e tarefas avulsas. Impeça reinícios e confira que nenhum possa se reconectar. Faça o backup final nesse ponto e valide sua restauração antes de migrar.
3. **Migre com o acesso fechado.** Preserve o tenant e o banco persistente. Use o [par de pacotes conferidos](backstage-050.md#host-upgrade-rehearsal), o módulo e os templates correspondentes. Com `writesEnabled: false` e `maintenance.enabled: false`, inicie uma única instância controlada da 0.5 com migrações habilitadas. Confira `001_request_receipts`, `002_order_dispatch` e `003_flow_receipts` em `iacstack_migrations`.
4. **Confira antes de reabrir.** Compare os IDs, donos, recursos, reservas e recibos em **Minhas solicitações** com o inventário. Verifique as tarefas originais e as evidências do repositório e do cluster. Confira o acesso de grupos e a revogação de membros. Não reenvie pedidos para recuperar respostas. Mantenha o acesso fechado em caso de dúvida. Só reative envios e manutenção após aceite do ambiente, com todas as réplicas atualizadas. Novos pedidos exigem novas prévias.

**Limites da reversão.** Pare as escritas e preserve o banco atualizado. Para suspender novos envios do fluxo, retire a política e mantenha destino, histórico e leitor compatível. Não existe migração reversa no local. Uma volta à 0.4 exige restaurar o banco anterior verificado, os pacotes, o módulo, os templates e as configurações correspondentes, após reconciliar todos os efeitos posteriores ao backup. Nunca aponte processos da 0.4 para o banco atualizado. A restauração pode ocultar recibos novos e não desfaz efeitos no Git ou no cluster. Em caso de incerteza, mantenha a parada e recupere com a versão compatível. Não apague recursos nem repita pedidos.

[Procedimento técnico](requests.md#host-migration) · [Permissões](requests.md#access-and-retention) · [Recuperação](requests.md#rollback-limits)

### Navegação e compatibilidade da 0.5.0

Registre o frontend apenas uma vez. Mantenha a aba Infrastructure do Catalog e as integrações da organização. O Backstage controla o histórico e o prefixo de instalação. Por padrão, `iacstack.ongoingTask` aponta para `scaffolder.ongoingTask` e `iacstack.selectedTemplate` para `scaffolder.selectedTemplate`. Use os destinos equivalentes de `app.routes.bindings` se necessário. Quando faltar uma rota, preserve o recibo e procure a equipe da plataforma. Não reenvie o pedido para recuperar o link.

Após o build local, use `CHROME=/usr/bin/chromium node lab/navigation-browser.mjs` para testar o prefixo, voltar e avançar, a proposta isolada e a ausência de rota com serviços simulados. Consulte a [matriz de hosts](backstage-050.md#host-navigation-and-compatibility). Ainda não há perfil de frontend homologado. A instalação estrita com Router DOM 7.18.8 falha em 1.57.0 e 1.58.0 mesmo sem o plugin. O pacote também alcança restrições de Router e Material UI por version-bridge e Catalog React. A 1.57.0 está abaixo dos mínimos da API de frontend e do Catalog.

Em cada versão candidata, verifique primeiro o host limpo fora deste checkout e depois uma cópia com os mesmos dois tgz. Compare os locks, peers, licenças, duplicações e auditorias de produção e completas. Confira a CLI e os tipos sem ignorar declarações, inicialização, registro único, autorização, histórico, links, idiomas e aparências após a atualização. Aguarde versões oficiais corrigidas e compatíveis. A exceção de 0.4.0 não se aplica.

## v0.4.0

Acompanhe a entrega e a aprovação de cada etapa em Minhas solicitações. Consulte as [notas da versão](release-0.4.0.md), a [instalação](install.md) e a [migração do histórico da 0.4](https://github.com/iacstack/backstage-plugin-iacstack/blob/v0.4.0/docs/requests.md).

## Idioma e opções da oferta na v0.3.0

[Configuração das opções](media/v030/choices-pt.png) · [Solicitação em inglês](media/v030/form-en.png)

O seletor no cabeçalho alterna entre **Português (BR)** e **English** sem perder os dados preenchidos. A escolha fica salva no navegador quando o armazenamento local está disponível. O texto escrito pela plataforma, as opções, os nomes técnicos e os manifestos mantêm o conteúdo original.

Em **Golden Path Studio → Nova oferta → Entradas**, adicione um campo e marque **Limitar a uma lista de opções**. Digite os valores separados por vírgula. Selecione um **Valor padrão** se quiser. Um campo obrigatório sem padrão exige uma escolha da squad. Por exemplo, na propriedade `tier` da oferta, use `type: string`, `enum: [T1, T2, T3, T4]` e, opcionalmente, `default: T2`. Se a squad selecionar `T4`, o módulo recebe `T4` sem conversão. O mesmo vale para outras listas permitidas pelo tipo do campo. Cada lista de escalares aceita até 32 valores distintos.

No Golden Path, use **Squad escolhe** para expor o campo. As substituições em execução têm autorização independente. Consulte o [exemplo de schema](catalog.md#portal-language-and-single-choice-inputs) e o [fluxo com saídas públicas](golden-path-085.md).

## v0.3.0

Consulte as [notas e limites da versão](release-0.3.0.md) e instale os dois pacotes da mesma versão. A navegação usa as APIs do Backstage. Verifique o roteador do host conforme o [guia de instalação](install.md).

Com `native-json-v1`, `spec.inputs` preserva valores JSON. A porta `listen_port: 80` é um inteiro. Com `Retain`, excluir a stack preserva a infraestrutura. Com `Destroy`, conclua a remoção de web-nginx antes da web-ec2 e da web-vpc.

O [guia de composição com o Controller 0.8.5](golden-path-085.md) mostra como ligar VPC, EC2 e Ansible no Studio e conferir as saídas na operação. O exemplo usa repositórios e revisões fictícios. A homologação em ambiente real continua pendente.

## Histórico da etapa v0.2.6

A v0.2.6 incorpora as quatro áreas da etapa anterior. Não haverá publicação separada da v0.2.5. Veja [evidências e capturas](development-0.2.6.md), [exemplo de configuração](../examples/central-catalog.yaml) e [guia completo](central-catalog.md).

1. Configure `iacstack.catalogs` no backend e no módulo do Scaffolder com o mesmo Git de definições, vínculos e pins. Um designer precisa de `iacstack.design` e grant explícito. Pode trabalhar sem cluster, namespace, permissão de frota ou destino. O acesso operacional continua independente.
2. Em **Golden Path Studio**, escolha o catálogo se houver vários. Informe ID, versão, título e vínculo autorizado. A classificação é opcional. O schema pode ficar vazio. Para o composto, selecione ofertas com versão e digest, declare dependências e escolha os campos fixos, expostos, compartilhados, padrão ou de contexto. Simule e envie para revisão Git. Registre o SHA real do merge, digest dos bytes originais e filhos autorizados somente após revisão independente.
3. Em **Infrastructure Catalog**, conceda `iacstack.consume` e um grant por usuário ou grupo verificado. Liste os destinos e versões permitidos, incluindo os filhos. Duas regras para a mesma pessoa no mesmo catálogo bloqueiam a solicitação. Um destino único é resolvido automaticamente. Quando há vários, o solicitante escolhe entre os autorizados.
4. Configure chaves públicas e valores de demonstração em `samples`. Atribua os valores reais pelo destino e pelo grant, sem duplicar chaves. Por exemplo, `contexts: {owner: business_unit}` liga o campo ao servidor. Um campo público chamado `namespace` continua sendo dado do módulo. A identidade do objeto é separada. Use `namePattern` e `displayPattern` com marcadores como `{context.business_unit}-{instance}-{node}`.
5. Antes de migrar, compare os YAMLs. A nova versão não injeta parâmetros. Se o módulo depender de `owner`, `service` ou `environment`, declare-os em uma nova versão revisada. Mantenha os pins anteriores intactos. O contrato legado v1alpha2 emite `map[string]string`. A composição nativa usa v1alpha3.

A v0.2.0 exige o **[IaC Stack Controller v0.6.0](https://github.com/iacstack/iac-stack-controller/releases/tag/v0.6.0)**. A homologação usou os sete CRDs, o chart OCI e a imagem oficial fixada por digest nos dois contextos. Confira a [qualificação e os limites](release-0.2.0.md) e a [instalação do controller](install.md#controller-and-runner). A [v0.1.0 publicada](release-0.1.0.md) permanece separada.

Configure `IACSTACK_CONTROLLER_IMAGE` no backend e a mesma referência na implantação do controller. Uma tag mutável ou outro digest não habilita as ações.

```sh
export IACSTACK_CONTROLLER_IMAGE='ghcr.io/iacstack/iacstack-controller@sha256:d0845b7e6b74953954b714611e6e289a2362ce2a56c3a8525283ac49687cc802'
```

## Desenvolvimento da v0.2.5

O mesmo plugin tem [quatro áreas](areas.md) com acesso determinado pelo backend. Para a versão atual, siga o [guia de instalação](install.md). O controller permanece na v0.6.0. As instruções de download continuam referentes à v0.2.0 publicada.

- **Operations** abre a frota para quem tem `fleet`. A aba Infrastructure continua na entidade. Grupo e rótulos apenas filtram. Cada operação exige permissão e escopo próprios.
- **Golden Path Studio** exige `fleet` e `design`. A plataforma autoriza repositório, diretório, SHA, alias de workflow e, opcionalmente, o identificador de engine em `catalog.registry.bindings`. Em **New offering**, selecione o vínculo e cadastre o schema. Por exemplo, crie a oferta `event-stream` com o inteiro `partitions` de 1 a 64 e padrão 3. Confira a prévia e envie a proposta. Após revisão independente e merge, registre em `entries` o commit efetivo e o SHA-256 dos bytes do arquivo. Recarregue a configuração e confira os grants de versão. Repita a revisão para o Golden Path, incluindo as referências exatas das ofertas em `requires`. **New version** preserva a versão anterior.
- **Infrastructure Catalog** exige `fleet` e `consume` para o registro versionado. Pesquise por metadados, selecione uma versão, confira os YAMLs e acompanhe a proposta pelo link da tarefa do Scaffolder. Após sincronização, use Operations e Requests conforme os grants. As ofertas vêm do Git autorizado. As instâncias vêm do cluster.
- **Change Review** reúne planos pendentes dos alvos permitidos. Filtre por escopo, abra o plano e confira tentativa, evidência, Plan ID e CHG. A decisão exige permissões de leitura e decisão, identidade mapeada, RBAC e estado atual. Um escopo parcial não representa a fila global.

Consulte as [capturas e os limites dos testes locais](development-0.2.5.md). A homologação e a publicação da v0.2.5 seguem pendentes.

## Instalar e autorizar

Para a candidata 0.5.0, siga a [parada coordenada e a recuperação](#preparar-a-atualização-do-host). Os comandos abaixo são de desenvolvimento local.

Use o Backstage com os sistemas novos de frontend e backend. Com Node 24.15 ou superior na linha 24, siga a [instalação completa](install.md). No checkout revisado, execute os comandos abaixo.

```sh
npm ci --ignore-scripts
npm run build
npm run lint
npm test
npm pack --workspaces
```

Para uma versão já aprovada, use o par de arquivos verificados nos pacotes app e backend do host. Registre a página uma vez e os módulos do backend e do Scaffolder. Em um upgrade, mantenha os pacotes e a configuração anteriores para rollback. Confirme a compatibilidade do controller, da imagem, dos CRDs e dos runners antes de liberar as ações. Deixe o overlay com tokens individuais de curta duração e autoridades certificadoras exclusivamente no servidor.

Use login verificável, política de permissões e [RBAC mínimo](install.md#authorization). O servidor confirma a identidade efetiva com SelfSubjectReview e a autorização com SelfSubjectAccessReview. A ausência de credencial ou a troca de identidade impede a operação. Separe projetista, solicitante, operador e revisor. Correlacione ator, UID e `X-Request-Id` no auditor do host. Evite registrar corpos, credenciais, planos ou valores de entrada. Exija que o runner higienize todo conteúdo antes da publicação.

## Criar e solicitar um Linux Web Server

1. Cadastre o [template protegido](../examples/golden.yaml) e configure o [catálogo de ofertas](catalog.md). Use o conteúdo de [registry.yaml](../examples/catalog/registry.yaml) em `catalog.registry` no destino. Troque os repositórios e SHAs de exemplo pelos aprovados. Valide o SHA-256 de cada arquivo no commit revisado. Restrinja versões por usuário em `catalogVersions`. Uma lista vazia não autoriza versões. Sem a lista, o papel acessa o catálogo registrado no escopo.
2. Na v0.2.0, em **IaC Stack → Golden Paths**, pesquise as ofertas e monte o grafo. No exemplo, a VM antecede os agentes, que antecedem o NGINX. Os dois playbooks têm campos diferentes. Fixe o disco e exponha a porta. O hostname compartilhado aparece uma única vez. Equipe e ambiente vêm do servidor. Valores inteiros e booleanos viram strings em `spec.inputs`. Use apenas referências opacas autorizadas para segredos.
3. Para editar, selecione a versão exata. **Preview as squad** simula a solicitação com o mesmo renderizador e as permissões de quem projeta. Somente o fluxo normal de **Preview files → Submit for review** envia uma tarefa. Compare as linhas alteradas e revise o arquivo da nova versão. A versão anterior fica intacta. Após revisão e merge independentes, registre o commit e o digest aprovados. O catálogo antigo continua disponível mediante configuração explícita. Compare os YAMLs antes de migrar.
4. Como solicitante, selecione uma oferta ou Golden Path e informe apenas os campos liberados. Revise os arquivos em `infra/<cluster>/<namespace>/`. O Scaffolder abre uma proposta de Git. Qualquer mudança de base ou conteúdo exige nova revisão. O sincronizador da plataforma entrega a revisão aprovada ao cluster. O controller executa as dependências. O portal não faz apply nem merge.
5. Em **My Squad**, confira o grupo autenticado e expanda o cluster para ver os namespaces. **All authorized** respeita os limites do backend. Em uma entidade do Catalog, abra **Infrastructure**. A topologia distingue dependência declarada de bloqueio observado. A aba **Execution** apresenta etapas, logs e evidências permitidas. O histórico respeita a retenção e a primeira tentativa é 0.

## Operações e limites

Em **Requests**, confira a identidade do alvo e o registro depois de reconciliar, executar OnDemand ou confirmar [retry](retry.md). Um timeout exige consultar o resultado antes de tentar novamente. Em **Governance**, o revisor verifica o plano exato, o prazo e os campos exigidos, inclusive o CHG quando aplicável. A origem da aprovação e o resultado de policy podem permanecer desconhecidos. Acesse [a configuração de rastreabilidade](install.md#views-provenance-and-optional-evidence) para habilitar links verificados e resumos de artefatos estruturados.

Foi aberta e fechada [uma proposta de teste no GitHub](https://github.com/iacstack/backstage-plugin-iacstack/pull/9) sem merge. GitLab e GitHub Enterprise usaram transporte simulado. Bitbucket e Azure permanecem indisponíveis. O ensaio inicial usou uma API EC2 emulada. Na homologação oficial, o Argo CD sincronizou uma revisão de laboratório autorizada. A fila do Scaffolder executou de fato em SQLite com identidades de teste, catálogo de exemplo e transporte Git simulado. A revisão humana independente, o IdP corporativo e o upgrade de um portal corporativo não foram demonstrados. Consulte [as capturas e os resultados](release-0.2.0.md).

## Avaliação isolada da 0.4.0

Instale o par local no mesmo host com o [template revisado](../examples/golden.yaml). Para pedidos por escopo, atualize também [Instância](../examples/instance.yaml) e [Ambiente](../examples/environment.yaml) após instalar o módulo correspondente. Use Acompanhar proposta nos três templates. Configure login, grupos verificados e banco persistente do Scaffolder. Mantenha as credenciais no backend. Separe autoria, consumo e revisão. Confira o [guia de instalação e migração](design/backstage-0.4.0.md) antes de habilitar atualização pelo GitHub. Compare os acessos de cada equipe e os arquivos gerados antes de trocar a política.

No Studio, confirme cada ligação entre saída pública e entrada compatível. No Catálogo, selecione o destino, preencha os campos liberados e confira o YAML. Depois de confirmar, acompanhe a tarefa e reabra o estado da proposta. A integração no Git não confirma sincronização ou execução. Se faltar evidência, confira o repositório e a tarefa sem repetir o envio. Após reiniciar o host, verifique a retenção da tarefa e teste a remoção de acesso do grupo.

Escolha inglês ou português e o tema local Light, Dark, Blue ou Red. O nome padrão é Capacidades. O administrador pode ajustar singular e plural sem alterar identificadores. A 0.8.5 é a referência nativa. A 0.8.7 ainda exige validação real.

## Minhas solicitações · candidata 0.4.0

No catálogo central habilitado, confira grupo, destino, modo e nomes antes de confirmar. Abra **Minhas solicitações** ou volte pelo menu depois de sair do formulário. Por padrão você vê os pedidos pessoais. Selecione uma squad autorizada para consultar os compartilhados. Filtre por datas UTC, destino, item, modo ou situação da entrega. Atualize o detalhe para consultar o Controller. O recibo não confirma execução.

No Git, criação da proposta, revisão, integração e sincronização são etapas independentes. No laboratório direto autorizado, a intenção pode iniciar imediatamente após a admissão. A aprovação do plano continua na área **Revisões**, com outra pessoa e a tentativa atual. Se a entrega ficar parcial ou incerta, preserve os filhos aceitos e procure a plataforma sem reenviar.

O [guia de configuração e reversão da 0.4](https://github.com/iacstack/backstage-plugin-iacstack/blob/v0.4.0/docs/requests.md) descreve a instalação com banco persistente, identidade individual, UID do grupo, permissões separadas e templates protegidos. Mantenha o Git por padrão. A opção direta exige destino novo e exclusivo, admissão restrita, origem aprovada e perfil 0.8.5 verificado. Para interromper envios, desative writesEnabled e preserve recibos e backups. Reconcilie pendências antes de restaurar a configuração anterior. O [perfil experimental 0.8.7 r3](design/backstage-0.4.0.md#int-087--isolated-r3-qualification) exige os sete CRDs fixados, descoberta alpha e beta nas operações de cluster e validação independente. As escritas continuam em alpha com workflowRef. Não há homologação real.
