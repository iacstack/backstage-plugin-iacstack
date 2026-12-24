# IaC Stack no Backstage

O portal reúne o catálogo de serviços, a frota Kubernetes e as operações permitidas por identidade. A primeira entrega combina o frontend, o backend e o módulo Scaffolder. A [versão v0.1.0](https://github.com/iacstack/backstage-plugin-iacstack/releases/tag/v0.1.0) traz dois pacotes para avaliação. A distribuição é feita no GitHub. npm e diretório oficial ficam para outra etapa.

## Instalação

Em uma pasta nova, baixe os dois arquivos .tgz e o SHA256SUMS da release. Verifique as somas antes de adicionar os pacotes ao Backstage existente.

```sh
gh release download v0.1.0 --repo iacstack/backstage-plugin-iacstack --dir /tmp/plugins
(cd /tmp/plugins && sha256sum --strict -c SHA256SUMS)
yarn --cwd packages/app add file:/tmp/plugins/iacstack-backstage-plugin-iacstack-0.1.0.tgz
yarn --cwd packages/backend add file:/tmp/plugins/iacstack-backstage-plugin-iacstack-backend-0.1.0.tgz
```

Registre o frontend uma única vez em `createApp`. No novo backend, adicione os exports padrão do pacote backend e de `/scaffolder`. Confira [registro e permissões mínimas](install.md) e os [limites da release](release-0.1.0.md). Use identidade verificada, política de permissões e tokens curtos por usuário. Conceda só os verbos necessários por namespace e alvo. Para reverter, restaure o build anterior do portal e retire registros e concessões do plugin sem alterar stacks ou state.

O retry é indisponível na v0.5.0. A avaliação isolada do perfil experimental exige o controller `af0d649836f501a9d2e931a20eec309da84dc689`, CRDs e CLI correspondentes, imagem fixada por digest e encerramento confirmado. A homologação do GitHub.com usou [uma proposta fechada sem merge](https://github.com/iacstack/backstage-plugin-iacstack/pull/6). GitHub Enterprise e GitLab foram simulados. Bitbucket e Azure continuam indisponíveis.

## Verificação de desenvolvimento

Consulte a [matriz de versões, capturas e limites](development-checks.md). O símbolo oficial acompanha o pacote. O tema segue o atributo `data-theme-mode` do Backstage. A frota distingue um OnDemand sem monitoramento contínuo de uma observação desconhecida. Horários usam o formato inglês e o fuso local.

A identidade que decide fica separada de autores, solicitantes e operadores em todos os escopos. O backend valida o usuário Kubernetes efetivo e usa o auditor do Backstage. Para investigar uma solicitação, correlacione `X-Request-Id`, ator e UID com o registro Kubernetes. Uma resposta incerta exige consulta ao registro antes de qualquer nova ação. A v0.5.0 mantém retry indisponível. O ensaio com o controller de desenvolvimento usa uma revisão e imagem fixas.

Os logs exibem até 160 linhas e 48 KiB, com aviso de corte. Artefatos acima de 256 KiB são recusados por inteiro. O runner precisa remover segredos e dados de state antes da publicação. Restrinja o acesso aos registros e evite armazenar cabeçalhos, corpos e dados de aprovação em proxies. Antes do merge, confira novamente o diff completo e a base protegida com revisão independente.

## Golden Paths

1. Registre o [template do Scaffolder](../examples/golden.yaml) e incorpore o [fragmento de configuração](../examples/golden-config.yaml) ao escopo do backend. A plataforma escolhe os tipos, aliases, origem, revisão imutável dos módulos, destinos e valores autorizados. Comece com `published: []`. O perfil de propostas usa a v0.5.0. No perfil experimental do controller, somente a mutação de retry foi liberada para teste.
2. Conceda `iacstack.design` ao autor e `iacstack.consume` à squad em contas separadas. Ambos precisam de acesso à frota e credenciais Kubernetes individuais de leitura. As credenciais do SCM ficam no backend. Proteja a branch, os templates, os diretórios de definições e os manifests com revisão humana independente.
3. Em **Golden Paths**, o autor escolhe o destino e cria `commerce` na versão `v1`. Adiciona Network, EC2, RDS e Ansible, define nomes, marca dependências e escolhe os campos que a squad pode preencher com **Squad chooses**. Valores fixos e referências de segredo vêm de listas autorizadas. O plugin não lê nem resolve Secrets.
4. **Preview files** mostra a [definição portátil](../blueprints/commerce/v1.yaml). **Review blueprint** identifica a definição e **Review infrastructure request** identifica os manifests da squad. **Regenerate preview** atualiza a prévia. Editar o formulário exige nova prévia. **Submit for review** solicita revisão pelo Scaffolder. Após a revisão humana e o merge autorizado, a plataforma cadastra o SHA completo do commit revisado em `catalog.golden.published`. O plugin não aprova nem mescla PRs.
5. A squad seleciona a versão, informa `orders`, tamanho médio, duas réplicas e backup ativo. Confere os [quatro YAMLs](../examples/golden/infra/golden/day2-operations) e solicita outro PR. O destino é `infra/<cluster>/<namespace>/`. O Argo CD sincroniza os manifests aprovados. O controller interpreta `dependsOn` e aplica sua governança. Um conflito exige consultar a tarefa, a branch e o PR existentes antes de reenviar.

O [registro de desenvolvimento](golden-paths.md#development-verification) distingue o teste de interface e ação com fila e escrita GitHub simuladas da leitura real do commit e da sincronização no Kind. A revisão humana e a publicação efetiva do catálogo continuam pendentes. As prévias foram locais, sem provisionar AWS.

## Instalação em um portal existente

1. Use Node 24.15 ou superior na linha 24.x. No checkout revisado, execute `npm ci --ignore-scripts`, `npm run build`, `npm run lint`, `npm test` e `npm pack --workspaces`.
2. Adicione o arquivo .tgz do frontend a packages/app e o do backend a packages/backend usando `yarn --cwd packages/app add file:/caminho/frontend.tgz` e o equivalente para o backend. Substitua os nomes pelos arquivos gerados. No novo frontend, inclua o export default de `@iacstack/backstage-plugin-iacstack` em features se o app não o descobrir automaticamente.
3. No backend, antes da inicialização, execute os dois registros abaixo. Mantenha os plugins de autenticação, permissões, catálogo e Scaffolder do portal.

```ts
backend.add(import('@iacstack/backstage-plugin-iacstack-backend'));
backend.add(import('@iacstack/backstage-plugin-iacstack-backend/scaffolder'));
```

4. Adapte [a configuração de exemplo](../examples/app-config.yaml) no backend. Use um namespace por domínio de autorização, referências canônicas de entidades, endereços HTTPS confiáveis e arquivos montados com tokens rotativos. Cada usuário precisa de identidade Kubernetes exclusiva. O backend confere o subject efetivo. O administrador atesta a versão do runner e o suporte à autorização técnica antes de cadastrar cada alvo. A tabela de [permissões e RBAC](install.md#authorization) especifica os verbos por recurso. Não entregue tokens de Kubernetes às squads. Bloqueie contas de automação e exija autenticação humana forte para decisões.
5. Registre [a instância](../examples/instance.yaml) e [o ambiente](../examples/environment.yaml) como Software Templates confiáveis no namespace default do catálogo. Configure a [integração do SCM](scm.md), a revisão obrigatória, os aliases, o módulo fixado por commit e o caminho GitOps. Restrinja quem pode criar templates ou usar ações genéricas do SCM. Proteja a branch de destino. Habilite a integração do Argo Server apenas em modo client com TLS e saídas sanitizadas.

## Jornada de exemplo

- A squad Alpha abre **Request infrastructure**, escolhe o ambiente, preenche `atlas`, `sandbox` e `small` e revisa os parâmetros. A ação cria um PR com quatro manifests. A equipe revisa a mudança em Git. Após a sincronização, **Fleet** mostra as stacks observadas. O término da tarefa Scaffolder não comprova provisionamento.
- Em **Infrastructure** na entidade cadastrada ou na página `/iacstack`, filtre por serviço e abra **Topology**. Network precede EC2 e Database. Ansible depende de ambas. Cada nó tem resultado independente. Transferência de outputs exige um contrato explícito do workflow.
- Em **History**, consulte tentativas retidas, filtros, etapas e evidências permitidas. Uma execução antiga pode perder logs ou artefatos. Campos desconhecidos permanecem sem confirmação. Em OnDemand, **N/A** indica que o monitoramento contínuo não se aplica quando a condição é atual, o estado é reconhecido e não há sinal de drift. **Unknown** permanece quando faltam evidências e **Detected** continua visível quando informado. Os horários usam inglês e o fuso local. Consulte as [capturas e os testes de interface](ux-verification.md).
- Em **Requests**, escolha `local-day2`, `local-a` e `install`. O pedido individual fixa UID, geração, revisão e overrides. Acompanhe o aceite e o resultado. Uma reconciliação usa o slot pré-criado, sem parâmetros. Se houver conflito ou timeout, consulte o registro antes de realizar nova operação. O retry manual não está disponível na v0.5.0.
- Em **Requests → Manual retry**, o [candidato em desenvolvimento](retry.md) mostra a elegibilidade observada pelo controller, o motivo de bloqueio ou a ausência de evidência. O acesso exige a permissão `iacstack.retry`, o alvo autorizado e RBAC individual. Confira o cluster, a stack, a sequência, a tentativa, o UID da execução e o hash da intenção. Confirme uma vez. O pedido reaproveita os inputs congelados. Acompanhe o recibo pelo próprio UID até a reserva e o resultado. Uma falha anterior do pedido individual permanece registrada mesmo após um retry bem-sucedido. O aviso de bloqueio para outro retry se refere à tentativa atual.
- Em **Governance**, apenas o aprovador humano pode conferir o resumo permitido, a tentativa, o ID do plano, o prazo e os campos exigidos. Rejeitar dispensa CHG. A autorização técnica e o claim são posteriores à aprovação. Uma suspensão nativa não libera esse fluxo.

O [laboratório](lab.md) usa apenas Kind e exemplos locais. Confira as [evidências e lacunas](qualification.md) e o [roadmap](../ROADMAP.md) antes de habilitar escrita. Para remover, retire os registros, pacotes e permissões da integração. Preserve stacks, workflows, CRDs e vínculos de state.

## GitHub e GitLab

No backend, associe cada destino a uma integração Backstage autorizada. Em `catalog`, configure `provider: gitlab` e `host: gitlab.example.org` ou `provider: github` e o host do GitHub. Omitir os dois preserva github.com. O administrador define dono, repositório, branch protegida, módulo e revisão. Para um módulo no host alternativo inclua também o domínio em `sourceHosts`. Consulte [os exemplos e as restrições](scm.md).

Registre somente os templates confiáveis. A plataforma propõe uma versão pelo Builder. Depois da revisão independente e do merge, o administrador fixa o SHA aprovado. A squad preenche os campos expostos e revisa cada YAML antes de enviar uma nova proposta. Acesse a tarefa do Scaffolder para obter o link do PR ou MR. Em caso de interrupção, confira a branch e a tarefa antes de reenviar. Mantenha a aprovação humana e a validação da revisão final no servidor Git.

A escrita Git foi exercitada com transporte simulado. A leitura pública fixada no GitHub e a sincronização no Kind são verificações separadas. Bitbucket Cloud, Bitbucket Server e Azure DevOps ficam indisponíveis nas versões examinadas.
