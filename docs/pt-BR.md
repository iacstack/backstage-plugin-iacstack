# IaC Stack no Backstage

O portal reúne o catálogo de serviços, a frota Kubernetes e as operações permitidas por identidade. A primeira entrega combina o frontend, o backend e o módulo Scaffolder. Os pacotes são candidatos locais. A publicação depende de revisão e autorização do mantenedor.

## Instalação em um portal existente

1. Use Node 24.15 ou superior na linha 24.x. No checkout revisado, execute `npm ci --ignore-scripts`, `npm run build`, `npm run lint`, `npm test` e `npm pack --workspaces`.
2. Adicione o arquivo .tgz do frontend a packages/app e o do backend a packages/backend usando `yarn --cwd packages/app add file:/caminho/frontend.tgz` e o equivalente para o backend. Substitua os nomes pelos arquivos gerados. No novo frontend, inclua o export default de `@iacstack/backstage-plugin-iacstack` em features se o app não o descobrir automaticamente.
3. No backend, antes da inicialização, execute os dois registros abaixo. Mantenha os plugins de autenticação, permissões, catálogo e Scaffolder do portal.

```ts
backend.add(import('@iacstack/backstage-plugin-iacstack-backend'));
backend.add(import('@iacstack/backstage-plugin-iacstack-backend/scaffolder'));
```

4. Adapte [a configuração de exemplo](../examples/app-config.yaml) no backend. Use um namespace por domínio de autorização, referências canônicas de entidades, endereços HTTPS confiáveis e arquivos montados com tokens rotativos. Cada usuário precisa de identidade Kubernetes exclusiva. O backend confere o subject efetivo. O administrador atesta a versão do runner e o suporte à autorização técnica antes de cadastrar cada alvo. A tabela de [permissões e RBAC](install.md#authorization) especifica os verbos por recurso. Não entregue tokens de Kubernetes às squads. Bloqueie contas de automação e exija autenticação humana forte para decisões.
5. Registre [a instância](../examples/instance.yaml) e [o ambiente](../examples/environment.yaml) como Software Templates confiáveis no namespace default do catálogo. Configure a integração GitHub, a revisão obrigatória, os aliases, o módulo fixado por commit e o caminho GitOps. Restrinja quem pode criar templates ou usar ações genéricas do SCM. Proteja a branch de destino. Habilite a integração do Argo Server apenas em modo client com TLS e saídas sanitizadas.

## Jornada de exemplo

- A squad Alpha abre **Request infrastructure**, escolhe o ambiente, preenche `atlas`, `sandbox` e `small` e revisa os parâmetros. A ação cria um PR com quatro manifests. A equipe revisa a mudança em Git. Após a sincronização, **Fleet** mostra as stacks observadas. O término da tarefa Scaffolder não comprova provisionamento.
- Em **Infrastructure** na entidade cadastrada ou na página `/iacstack`, filtre por serviço e abra **Topology**. Network precede EC2 e Database. Ansible depende de ambas. Cada nó tem resultado independente. Transferência de outputs exige um contrato explícito do workflow.
- Em **History**, consulte tentativas retidas, filtros, etapas e evidências permitidas. Uma execução antiga pode perder logs ou artefatos. Campos desconhecidos permanecem sem confirmação. O estado Idle de uma rotina OnDemand não garante ausência de drift.
- Em **Requests**, escolha `local-day2`, `local-a` e `install`. O pedido individual fixa UID, geração, revisão e overrides. Acompanhe o aceite e o resultado. Uma reconciliação usa o slot pré-criado, sem parâmetros. Se houver conflito ou timeout, consulte o registro antes de realizar nova operação. O retry manual não está disponível na v0.5.0.
- Em **Requests → Manual retry**, o [candidato em desenvolvimento](retry.md) mostra a elegibilidade observada pelo controller, o motivo de bloqueio ou a ausência de evidência. O acesso exige a permissão `iacstack.retry`, o alvo autorizado e RBAC individual. Confira o cluster, a stack, a sequência, a tentativa, o UID da execução e o hash da intenção. Confirme uma vez. O pedido reaproveita os inputs congelados. Acompanhe o recibo pelo próprio UID até a reserva e o resultado. Uma falha anterior do pedido individual permanece registrada mesmo após um retry bem-sucedido. O aviso de bloqueio para outro retry se refere à tentativa atual.
- Em **Governance**, apenas o aprovador humano pode conferir o resumo permitido, a tentativa, o ID do plano, o prazo e os campos exigidos. Rejeitar dispensa CHG. A autorização técnica e o claim são posteriores à aprovação. Uma suspensão nativa não libera esse fluxo.

O [laboratório](lab.md) usa apenas Kind e exemplos locais. Confira as [evidências e lacunas](qualification.md) e o [roadmap](../ROADMAP.md) antes de habilitar escrita. Para remover, retire os registros, pacotes e permissões da integração. Preserve stacks, workflows, CRDs e vínculos de state.
