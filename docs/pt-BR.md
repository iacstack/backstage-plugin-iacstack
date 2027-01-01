# IaC Stack no Backstage

## v0.5.0 beta

A [versão 0.5.0](https://github.com/iacstack/backstage-plugin-iacstack/releases/tag/v0.5.0) é recomendada para testes e homologação em ambiente isolado. Por estar em beta, ainda não recomendamos o uso em produção.

### Instalar o par publicado

Use uma cópia isolada do Backstage com os novos sistemas de frontend e backend. Mantenha a escrita e a manutenção desativadas. Se vier da 0.4, suspenda os envios, esvazie a fila, pare os processos antigos e teste a restauração do banco antes de migrar.

Na raiz do Backstage, use Linux ou WSL com GitHub CLI, GNU coreutils e o Yarn do host. Baixe os arquivos em uma pasta nova e confira os dois pacotes.

```sh
plugins="$(mktemp -d)"
gh release download v0.5.0 --repo iacstack/backstage-plugin-iacstack --dir "$plugins"
(cd "$plugins" && sha256sum --strict -c SHA256SUMS)
```

Só continue se **os dois arquivos da 0.5.0** aparecerem com `OK`. No mesmo terminal, instale o frontend no app e o backend no servidor.

```sh
yarn --cwd packages/app add "@iacstack/backstage-plugin-iacstack@file:$plugins/iacstack-backstage-plugin-iacstack-0.5.0.tgz"
yarn --cwd packages/backend add "@iacstack/backstage-plugin-iacstack-backend@file:$plugins/iacstack-backstage-plugin-iacstack-backend-0.5.0.tgz"
```

[Registre os plugins uma única vez](install.md#register-the-plugins). Para builds futuros, preserve os arquivos em uma pasta privada permanente. Não compartilhe referências a caminhos temporários no lockfile.

No Backstage 1.58.0 com Yarn, a página e a aba Infrastructure abriram. O [teste no Kind](https://github.com/iacstack/backstage-plugin-iacstack/actions/runs/53139824777) usou o Controller 0.6.0. Os leitores opcionais da [0.9.1](controller-profiles.md#operational-status-091) foram testados com dados simulados. GitHub e GitLab reais, aprovação humana e migração completa ainda não foram homologados. Confira à parte o [alerta do React Router no host](release-0.5.0.md#host-dependency-advisory).

Se você só quer conhecer as telas com dados simulados, use a alternativa abaixo. Não precisa instalar os pacotes no seu portal.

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

### Pedir e acompanhar

1. Quem tem permissão de consumo e histórico entra em **Minhas solicitações**. Abra o catálogo, escolha um único grupo e destino, preencha os parâmetros e confira a versão, o responsável, os arquivos e o modo de entrega. A entrega direta pode iniciar reconciliação imediatamente.
2. Confirme uma vez e guarde o link. Se a resposta demorar, abra o pedido e atualize a leitura. Peça à plataforma que confira a fila antes de qualquer reenvio. Outros membros autorizados podem ler o pedido sem acesso à tarefa do autor.
3. Em Git, acompanhe revisão, merge e sincronização. Na entrega direta, confira a admissão de cada recurso. A tela consulta pedidos ativos a cada 12 segundos em condições normais. Ela aumenta o intervalo após falhas e pausa quando está oculta ou o resultado é final. Uma observação com cinco minutos fica desatualizada. Atualizar uma etapa só repete a leitura.
4. Encaminhe o plano pendente a um revisor independente em **Revisão de mudanças**. Cada plano tem sua própria evidência, prazo e decisão. A aceitação da decisão ainda pode aguardar entrega. Verifique todas as etapas no Controller.
5. No Studio, confira a saída do produtor, a entrada do consumidor e a dependência direta. Preserve a versão publicada, compare a nova versão nativa, simule os parâmetros da squad e peça revisão do Git. A migração para o catálogo do Controller 0.9 permanece indisponível.

No [laboratório de Composition](controller-profiles.md#isolated-linux-lab), **Intenção aceita** confirma a entrega do pai. A execução depende da confirmação do Controller e de cada filho. Se o acesso for negado, peça à equipe de plataforma para conferir seu escopo. Em caso de conflito ou dado desatualizado, atualize a consulta e peça à equipe para conferir a identidade e a geração do recurso. Se a leitura estiver indisponível, atualize ou consulte a equipe. Guarde o ID e não reenvie. O histórico de entrega permanece separado das tentativas do Controller, mesmo quando elas expiraram ou o acesso está restrito ou desativado.

### Preparar a atualização do host

Use os dois pacotes da 0.5.0 verificados acima e confira o [roteiro de migração do host](backstage-050.md#host-upgrade-rehearsal).

- Instale os [peers do provedor escolhido](scm.md) e registre uma vez a interface, o backend e o módulo do Scaffolder. Se usar a fábrica da organização, siga o exemplo de registro do host. Separe o leitor das credenciais de escrita.
- Congele envios e esvazie a fila. Teste o backup e a restauração. Aplique as [migrações 001 e 002](requests.md) com escrita e manutenção desligadas. Mantenha um tenant estável. Confira o UID de cada grupo, o vínculo de membro e o teto de ações do usuário em cada [escopo](../examples/app-config.yaml). Os direitos de grupo não se somam.
- Preserve Git como padrão. Use o [template protegido](../examples/golden.yaml). Restrinja o [modo direto](../examples/intent.yaml) a destinos exclusivos aprovados. Valide o [perfil exato](controller-profiles.md), os controles de admissão e a identidade de cada usuário. Apenas o [laboratório local temporário](controller-profiles.md#isolated-linux-lab) aceita a candidata 81e31b0 do Controller 0.9. O catálogo envia um único IaCStackComposition. Minhas solicitações verifica UID, geração, revisão e vínculo das filhas antes de exibir o estado atual e o impacto V2 autorizados. O Request Journal registra a entrega do pedido. O perfil I6 exige `history: "disabled"` e não consulta `executionHistory`. Consulte o [preparo em Linux](lab.md#controller-i6-preparation). O modo normal permanece desabilitado para 0.9. Não há suporte oficial nem dispensa para o host.
- Se for necessário reverter, interrompa os envios e reconcilie pedidos em aberto e gravações posteriores ao backup. Preserve o histórico e o acesso de leitura. Restaure o par, os templates e as configurações compatíveis. Não reaplique pedidos nem apague recursos para compensar uma falha.

A instalação continua bloqueada até resolver os peers do React Router em um host compatível e corrigido. Consulte os [alertas de dependências](backstage-050.md#dependency-and-acceptance-limits). O resultado da auditoria local não autoriza exceções no host.

### Navegação e compatibilidade da 0.5.0

Registre o frontend apenas uma vez. Mantenha a aba Infrastructure do Catalog e as integrações da organização. O Backstage controla o histórico e o prefixo de instalação. Por padrão, `iacstack.ongoingTask` aponta para `scaffolder.ongoingTask` e `iacstack.selectedTemplate` para `scaffolder.selectedTemplate`. Use os destinos equivalentes de `app.routes.bindings` se necessário. Quando faltar uma rota, preserve o recibo e procure a equipe da plataforma. Não reenvie o pedido para recuperar o link.

Após o build local, use `CHROME=/usr/bin/chromium node lab/navigation-browser.mjs` para testar o prefixo, voltar e avançar, a proposta isolada e a ausência de rota com serviços simulados. Consulte a [matriz de hosts](backstage-050.md#host-navigation-and-compatibility). Ainda não há perfil de frontend homologado. A instalação estrita com Router DOM 7.18.8 falha em 1.57.0 e 1.58.0 mesmo sem o plugin. O pacote também alcança restrições de Router e Material UI por version-bridge e Catalog React. A 1.57.0 está abaixo dos mínimos da API de frontend e do Catalog.

Em cada versão candidata, verifique primeiro o host limpo fora deste checkout e depois uma cópia com os mesmos dois tgz. Compare os locks, peers, licenças, duplicações e auditorias de produção e completas. Confira a CLI e os tipos sem ignorar declarações, inicialização, registro único, autorização, histórico, links, idiomas e aparências após a atualização. Aguarde versões oficiais corrigidas e compatíveis. A exceção de 0.4.0 não se aplica.

## v0.4.0

Acompanhe a entrega e a aprovação de cada etapa em Minhas solicitações. Consulte as [notas da versão](release-0.4.0.md), a [instalação](install.md) e a [migração do histórico](requests.md).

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

Use o Backstage com os sistemas novos de frontend e backend. Com Node 24.15 ou superior na linha 24, siga a [instalação completa](install.md). No checkout revisado, execute os comandos abaixo.

```sh
npm ci --ignore-scripts
npm run build
npm run lint
npm test
npm pack --workspaces
```

Instale os dois arquivos locais nos pacotes app e backend do host. Registre a página uma vez e os módulos do backend e do Scaffolder. Em um upgrade, mantenha os pacotes e a configuração anteriores para rollback. Confirme a compatibilidade do controller, da imagem, dos CRDs e dos runners antes de liberar as ações. Deixe o overlay com tokens individuais de curta duração e autoridades certificadoras exclusivamente no servidor.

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

No Studio, confirme cada ligação entre saída pública e entrada compatível. No Catálogo, selecione o destino, preencha os campos liberados e confira o YAML. Depois de confirmar, acompanhe a tarefa e reabra o estado da proposta. A integração no Git não confirma sincronização ou execução. Se faltar evidência, confira o repositório e a tarefa antes de repetir. Após reiniciar o host, verifique a retenção da tarefa e teste a remoção de acesso do grupo.

Escolha inglês ou português e o tema local Light, Dark, Blue ou Red. O nome padrão é Capacidades. O administrador pode ajustar singular e plural sem alterar identificadores. A 0.8.5 é a referência nativa. A 0.8.7 ainda exige validação real.

## Minhas solicitações · candidata 0.4.0

No catálogo central habilitado, confira grupo, destino, modo e nomes antes de confirmar. Abra **Minhas solicitações** ou volte pelo menu depois de sair do formulário. Por padrão você vê os pedidos pessoais. Selecione uma squad autorizada para consultar os compartilhados. Filtre por datas UTC, destino, item, modo ou situação da entrega. Atualize o detalhe para consultar o Controller. O recibo não confirma execução.

No Git, criação da proposta, revisão, integração e sincronização são etapas independentes. No laboratório direto autorizado, a intenção pode iniciar imediatamente após a admissão. A aprovação do plano continua na área **Revisões**, com outra pessoa e a tentativa atual. Se a entrega ficar parcial ou incerta, preserve os filhos aceitos e procure a plataforma antes de reenviar.

O [guia de configuração e reversão](requests.md) descreve a instalação com banco persistente, identidade individual, UID do grupo, permissões separadas e templates protegidos. Mantenha o Git por padrão. A opção direta exige destino novo e exclusivo, admissão restrita, origem aprovada e perfil 0.8.5 verificado. Para interromper envios, desative writesEnabled e preserve recibos e backups. Reconcilie pendências antes de restaurar a configuração anterior. O [perfil experimental 0.8.7 r3](design/backstage-0.4.0.md#int-087--isolated-r3-qualification) exige os sete CRDs fixados, descoberta alpha e beta nas operações de cluster e validação independente. As escritas continuam em alpha com workflowRef. Não há homologação real.
