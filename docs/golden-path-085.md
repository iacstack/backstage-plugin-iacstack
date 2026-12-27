# Golden Path com o Controller 0.8.5

**Plugin v0.3.0.** Veja as [notas e limites da versão](release-0.3.0.md). O [exemplo de catálogo](../examples/golden-path-085/app-config.yaml) usa repositórios e hashes fictícios. O teste local exercita o código do [Controller 0.8.5](https://github.com/iacstack/iac-stack-controller/tree/3234ab12ce710f58af09a306e59cb2697152bfac) com dados em memória. A instalação com workflows reais precisa de homologação.

Baixe a [prévia interativa](media/v030/Golden-Path.html) e abra o arquivo localmente. Selecione VPC, EC2 ou NGINX para comparar o YAML de cada etapa. A prévia inclui a captura do Studio e funciona offline.

## O que a squad recebe

Para a solicitação `web`, a squad informa o nome da instância, confirma o CIDR e escolhe o tipo da EC2. O Studio permite fixar valores, usar defaults, expor parâmetros, compartilhar campos, usar contexto ou escolher uma saída de uma dependência. O formulário da squad exibe apenas os parâmetros expostos. A prévia traz três arquivos no mesmo namespace. Uma proposta Git inclui todos eles.

| Stack | Inputs da solicitação | Valores obtidos na execução | Saídas públicas |
| --- | --- | --- | --- |
| [web-vpc](../examples/golden-path-085/offerings/vpc/v1.yaml) | `cidr`, padrão `10.42.0.0/16` | Nenhum | `vpc_id`, `subnet_id`, `security_group_ids` |
| [web-ec2](../examples/golden-path-085/offerings/ec2/v1.yaml) | `instance_type`, padrão `t3.micro` | IDs da VPC e da sub-rede, lista de grupos | `instance_id`, `private_ip`, `host_vars` |
| [web-nginx](../examples/golden-path-085/offerings/nginx/v1.yaml) | Porta 80 pelo default | `host` e o objeto `host_vars` da EC2 | Apenas `BUILD_ID` como metadado informativo, se coletado |

## Como montar no Studio

1. Use um [catálogo central](central-catalog.md). Mantenha as ofertas e os Golden Paths em Git, por exemplo em `infra-catalog`. O repositório GitOps de solicitações pode ser outro. Cada módulo ou playbook pode ter seu próprio repositório no host SCM configurado.
2. Registre em `registry.bindings` a URL HTTPS, o caminho relativo, a tag Git em `release`, o commit completo em `revision`, o motor e o alias do workflow. Use a URL limpa e os campos separados. O backend consulta a tag no preview e na submissão e bloqueia uma tag movida. O YAML usa o commit em `sourceRef.version`.
3. Em **New offering**, selecione o perfil nativo e o módulo aprovado. Defina campos obrigatórios e defaults. Em **Public outputs**, adicione cada nome e tipo. Use `Continuous` para os produtores. Em coleções que recebem um valor de outra stack, mantenha marcada a opção de receber uma saída sem escolhas predefinidas. Para literais, liste as opções aprovadas.
4. Revise e publique uma versão de cada oferta no catálogo. Fixe o commit do arquivo e seu SHA-256 sobre os bytes exatos, inclusive a quebra de linha final. Ao editar uma oferta, atualize primeiro seu digest no registro e nas referências do Golden Path. Depois recalcule o digest do Golden Path e sua lista `requires`. O exemplo usa UTF-8 e LF. Preserve as versões já publicadas.
5. Em **New Golden Path → Add offerings**, adicione VPC, EC2 e NGINX nessa ordem. Em EC2, marque VPC em **Depends on** e selecione as três saídas correspondentes. Em NGINX, marque EC2, conecte `host` a `ec2.private_ip` e `host_vars` a `ec2.host_vars`. Escolha **Default or omit** na porta. Consulte o [Golden Path completo](../examples/golden-path-085/blueprints/web-server/v1.yaml).
6. Use **Preview as squad** e **Simulate manifests**. A simulação usa um destino fictício e independe de Kubernetes. Revise a definição e publique uma versão pelo processo normal de Git. Para a solicitação da squad, o Scaffolder revalida os arquivos, as permissões, os commits, o destino e a prévia antes de abrir uma proposta de revisão.

Por exemplo, o campo `parameters.host` do catálogo contém `{ output: { stack: ec2, name: private_ip } }`. Com a instância `web`, o trecho da intenção do NGINX fica assim.

```yaml
spec:
  dependsOn:
    - name: web-ec2
  inputs:
    listen_port: 80
  inputRefs:
    host:
      stack: web-ec2
      output: private_ip
    host_vars:
      stack: web-ec2
      output: host_vars
```

## Tipos no CRD público

No perfil nativo, `spec.inputs` é um objeto JSON. O valor de `listen_port: 80` é inteiro. Aspas em `"80"` mudariam o tipo para string. O mapa de strings pertence ao perfil legado. A [referência pública](https://github.com/iacstack/iac-stack-controller/blob/v0.8.5/website/content/docs/reference/iacstack-api.pt-br.md#L145), o [CRD](https://github.com/iacstack/iac-stack-controller/blob/v0.8.5/config/crd/iacstack.yaml#L97-L137) e o [CRD do chart](https://github.com/iacstack/iac-stack-controller/blob/v0.8.5/charts/iacstack-controller/crds/iacstack.yaml#L97-L137) da v0.8.5 já descrevem valores JSON. Confira se o CRD instalado corresponde à versão pública antes da homologação.

## Regras de composição

- A extensão exige `portal.iacstack.io/v1alpha3` e ofertas `native-json-v1` nas duas pontas. As intenções continuam em `iacstack.io/v1alpha1`. O formato v1alpha2 permanece separado.
- `dependsOn` organiza a execução. `inputRefs` liga cada input a uma saída pública declarada de uma dependência direta e anterior. A primeira stack não pode receber referências. O nome final considera `namePattern`. Renomear um nó atualiza as ligações. Para remover uma fonte, desconecte primeiro os inputs dependentes.
- Os tipos `string`, `integer`, `boolean`, `array` e `object` devem coincidir. A validação cobre o tipo declarado no catálogo. Cabe ao workflow garantir o tipo real, o conteúdo das coleções e a ausência de dados sensíveis. O Controller preserva os tipos JSON e ignora os tipos do catálogo.
- Um input ligado a uma saída não recebe literal, fallback de default nem override. Campos de contexto obrigatório, referências a segredos e campos limitados por enum, expressão regular ou intervalo não aceitam essa ligação. Coleções sem enum só aceitam saída ou omissão quando opcionais. O catálogo limita nomes de saída a 32 caracteres minúsculos, dígitos e sublinhado, com letra inicial. Use até 32 saídas e 32 inputs efetivos por stack.
- Uma saída só deve conter dados públicos. O Controller limita a 2 KiB o mapa de saídas e a 2 KiB o de metadados, dentro do envelope total de 4 KiB. Não envie credenciais, chaves, state, planos nem dados sensíveis aninhados.

## Ativação por destino e execução

Veja a [matriz e os campos obrigatórios](design/catalog-v1alpha3.md). No `nativeRuntime` do destino, confirme `version: v0.8.5` e `claimProtocol: ControllerClaimV1`, o pacote de conformidade, os hashes verificados de artefatos, os leitores, o motor e os digests de **todas** as ofertas aprovadas. Essa configuração é uma declaração da plataforma. O catálogo central não inspeciona o cluster. A falta desses campos bloqueia a publicação da extensão. Um destino 0.8.0 mantém o comportamento anterior.

Os workflows precisam aceitar o contrato nativo e publicar as saídas selecionadas no resultado. Consulte a [decisão do Controller](https://github.com/iacstack/iac-stack-controller/blob/3234ab12ce710f58af09a306e59cb2697152bfac/docs/adr/0029-native-public-output-composition.md). A CLI 0.8.5 oferece `--collect-outputs` para a saída JSON do Terraform/OpenTofu e `--output-values-file` para um mapa já selecionado e público. A coleta de metadados usa `--collect-execution-data` separadamente. Só declare variáveis públicas. O fingerprint de mudança não transporta valores.

O Controller aguarda o produtor pronto e a publicação válida, resolve as referências e fixa os inputs da tentativa. Uma mudança de saída sozinha não agenda um novo apply. A instância provisionada ainda pode estar inicializando. No playbook, monte o inventário segundo o ambiente e use `ansible.builtin.wait_for_connection` antes da configuração. Uma verificação separada também pode ser outra oferta.

## Operação e homologação

Em [Operations](install.md), configure o deployment e `authorizedRunner` para `v0.8.5` com os pins nativos verificados. Para ver os valores, conceda `detail` e `execution` no escopo e inclua `publications` em `targets[].native.operations` da stack exata. Confira UID, geração, engine e hash da integração. Cada permissão de alteração ou aprovação é independente. A visão geral mostra as saídas com sequência, UID do workflow, geração e horário. `Fresh` indica a publicação verificada. `Stale`, `Unavailable` ou `Unverified` ocultam os valores. A prontidão da stack é uma condição separada. Metadados de execução ficam em outra seção e nunca viram inputs ou aprovação.

Antes de promover, valide em sandbox autorizado o PR real, a sincronização, a aprovação do plano correto e a chegada dos valores ao executor. Interrompa um produtor e confirme o bloqueio do consumidor. Recupere a publicação, confira a execução permitida e valide o NGINX. O teste local usa os três YAMLs em memória e não executa ações de infraestrutura.

## Remoção e disponibilidade dos inputs

O plugin gera `spec.lifecycle.deletionPolicy: Retain` no exemplo. Se o GitOps apagar os objetos ao remover os arquivos, a infraestrutura continua existindo. Uma solicitação explícita de `spec.lifecycle.destroy: true` é uma operação separada.

Se a plataforma adotar `deletionPolicy: Destroy`, revise e sincronize a política antes de solicitar a exclusão. Faça a remoção em ordem inversa e confirme cada etapa.

1. Remova `web-nginx` primeiro. Preserve a EC2, a conectividade, os outputs e a configuração necessária ao playbook até concluir o teardown.
2. Após confirmar a destruição do consumidor, remova `web-ec2`. Mantenha a rede e suas dependências até concluir a remoção da instância.
3. Remova `web-vpc` por último. Confira o resultado no provedor.

O [Controller bloqueia a remoção do produtor](https://github.com/iacstack/iac-stack-controller/blob/v0.8.5/internal/controller/model.go#L262-L310) enquanto um consumidor no grafo ainda não tiver uma confirmação atual de `Destroyed`. Preserve `dependsOn` até o fim. Uma destruição confirmada limpa a publicação do produtor.

Para o teardown, o Controller [restaura os inputs da última aplicação bem-sucedida](https://github.com/iacstack/iac-stack-controller/blob/v0.8.5/internal/controller/input_refs.go#L85-L117) a partir de `status.lastEffectiveIntent`. Isso preserva o IP e as variáveis usados pelo NGINX mesmo se a publicação da EC2 já estiver desatualizada. A máquina precisa continuar acessível. Mantenha `sourceRef`, `inputRefs` e inputs literais compatíveis com o último apply. Sem o registro correspondente, um novo destroy com referências fica bloqueado.

## Reproduzir localmente

Use o Node suportado pelo projeto, um Chrome local e, para a última etapa opcional, uma cópia do Controller no commit acima com o Go do projeto e dependências já disponíveis. O teste Go usa um overlay temporário e objetos em memória.

```bash
npm ci --ignore-scripts
npm run lint
npm test
npm run build
node --import tsx --test tests/argo-inline-http.ts
export CHROME=/caminho/para/chrome
export CAPTURE="$PWD/.lab/web-085"
node lab/composition.mjs
CONTROLLER=/caminho/para/iac-stack-controller bash lab/verify-composition.sh
```

O [teste do Studio](../lab/composition.mjs) usa Chromium sem requisições externas e grava os três arquivos do destino simulado quando `CAPTURE` está definido. O [teste de integração](../lab/portal_golden_path_085_test.go) entrega esses arquivos ao código real do Controller, testa bloqueio, tipos, origem e restauração para destroy. Consulte também [ADR 0012](adr/0012-public-output-composition.md) e o [processo de qualificação](qualification-runbook.md).
