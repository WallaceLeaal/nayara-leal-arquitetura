# Nayara Leal · Área do escritório

## Abrir o site no Codespaces

Na raiz do repositório, com Node.js 24, execute `npm run setup` no primeiro uso ou ao atualizar as dependências. Se já rodou `npm ci` em `site/`, pule essa etapa.

Execute `npm run dev` na raiz e abra a porta **8790** em **PORTS**. Esse comando gera o site e inicia o Cloudflare Pages com Functions e D1 local. A primeira execução baixa o Wrangler. Para conferir a API, abra `/api/sombra?angulo=45` e procure o valor 2.7 em metros.

Use Ctrl+C para parar. Depois de alterar os arquivos da versão estática, reinicie o comando para gerar as páginas novamente. Para o primeiro acesso local, siga as instruções de e-mail abaixo. Não use o segredo de produção.

Para a versão Next.js com MySQL, execute `npm run dev:next` na raiz ou `npm run dev` dentro de `site/`.

## Acesso fechado e recuperação de senha

### Primeiro acesso do administrador

1. Configure o D1 e as variáveis da tabela abaixo antes de iniciar o ambiente. Confira a grafia de `OFFICE_OWNER_EMAIL` com cuidado. Quem controla essa caixa postal poderá administrar a equipe.
2. Abra `/area` no endereço definido em `RESET_ORIGIN`. Clique em **Esqueci minha senha** e informe o e-mail configurado. Nenhuma senha é gerada pelo desenvolvedor.
3. Abra a mensagem do escritório em até 15 minutos, confira o domínio, siga o link e digite a nova senha duas vezes. No primeiro acesso externo, adicione a chave manual ao aplicativo autenticador em modo baseado em tempo. Guarde uma cópia privada separada da senha. Confirme os seis dígitos, salve e espere o próximo código para entrar.
4. Se o D1 já tinha uma conta na tabela `owner`, essa conta tem prioridade. Preserve o segredo original. Sem autenticador configurado, use **Esqueci minha senha** uma vez para vinculá-lo. As sessões antigas exigem novo login. Mudar a variável depois da criação não transfere a administração. Se o endereço estiver errado, suspenda o envio e revise o banco antes de prosseguir.

### Convidar e remover pessoas

1. No painel, expanda **Gerenciar acessos**. Preencha nome e e-mail e escolha o perfil. Somente o administrador vê a equipe e pode criar ou revogar convites.
2. **Arquiteta** administra projetos e parceiros, publica e consulta métricas. **Colaborador** vê e edita todos os rascunhos de projetos e envia fotos. Não altera conteúdo publicado, remove fotos, publica, gerencia parceiros nem consulta métricas.
3. Clique em **Enviar convite** e confira os dados antes de confirmar. O destinatário recebe um link de uso único válido por 24 horas. A conta pendente não pode usar recuperação para contornar o convite.
4. A pessoa abre o link, define a própria senha, configura seu autenticador e entra com o e-mail convidado e um código novo. O perfil é decidido pelo servidor.
5. Para interromper o acesso, clique em **Cancelar convite** ou **Desativar** e confirme. A desativação invalida sessões, senha e links daquela pessoa. Os projetos permanecem. Para trocar de perfil, desative e use **Preparar novo convite**. Confira o perfil e envie de novo.
6. A lista mostra os últimos 20 eventos em horário de Brasília, incluindo acessos, recusas e alterações de conteúdo. Os registros anteriores a 90 dias são limpos no próximo login bem-sucedido.


O fluxo atende apenas `/area` no Cloudflare Pages com D1. O administrador local do Next.js com MySQL mantém seu próprio login. Sem configuração de envio, o login continua disponível e o botão de recuperação fica oculto.

### Revisão sem envio real

Use Node.js 24 na raiz. Os testes da API usam SQLite em memória e simulam a entrega. Os testes de navegador exigem as dependências do site e Chromium.

```bash
npm run setup
node --test site/tests/recovery.test.mjs site/tests/security.test.mjs
(cd site && npx playwright install chromium)
npm run build:free
npm --prefix site run test:free
```

### Segurança no Pages

1. Em uma prévia isolada, confirme o endereço HTTPS. Em Cloudflare → Turnstile, crie um widget gerenciado limitado ao hostname exato. Guarde o segredo exclusivamente no servidor. Use outro widget e outro D1 para produção.
2. Configure os vínculos e segredos no ambiente correspondente do Pages. Fora de localhost e loopback, o painel bloqueia o acesso se a origem, o Turnstile ou a chave do segundo fator não estiverem configurados. O site público continua acessível. Nenhum segredo deve entrar no Git.
3. Gere MFA_KEY com um gerador seguro de 32 bytes aleatórios em hexadecimal minúsculo e guarde uma cópia em cofre separado. O banco contém as chaves TOTP cifradas com AES-GCM. Trocar a chave sem migrar os dados bloqueia contas já vinculadas. A recuperação de senha preserva o autenticador. Se um membro perder o dispositivo e a cópia, confirme a identidade fora do sistema antes de desativar e convidar de novo. Para o titular, restaure a cópia segura do autenticador. Não há recuperação automática do segundo fator por e-mail.
4. Teste a prévia com os serviços reais antes de publicar. Confira no painel da Cloudflare o consumo de CPU do PBKDF2-SHA256 de 600 mil iterações, inclusive no primeiro login de uma conta antiga. Verifique se a entrega pelo Resend funciona com seu domínio. Não compartilhe banco nem segredos com branches de terceiros.
5. Confira os eventos em **Gerenciar acessos**. Após cinco falhas para o mesmo endereço em dez minutos, o sistema tenta avisar o titular pelo Resend, no máximo uma vez a cada 30 minutos no escritório. O limite é de 12 tentativas por IP e 10 por endereço em dez minutos. Um sucesso limpa o contador de tentativas do endereço. Sessões expiram após 30 minutos sem atividade no servidor ou oito horas no total.
6. Verifique D1 → Time Travel antes de mudanças. O teste automatizado usa apenas uma cópia local descartável. Uma restauração real pode reativar contas, links e sessões. Restrinja o painel antes da operação, invalide sessões e links e revise permissões, fatores e desligamentos antes de liberar. Nunca faça um ensaio sobrescrevendo produção.

### Configuração por ambiente

| Nome | Valor |
| --- | --- |
| `DB` | Vínculo D1, isolado por ambiente |
| `OFFICE_OWNER_EMAIL` | E-mail privado do administrador inicial, definido somente no servidor |
| `MFA_KEY` | Segredo independente de 64 caracteres hexadecimais minúsculos |
| `TURNSTILE_SITE_KEY` | Chave pública do widget |
| `TURNSTILE_SECRET` | Segredo do mesmo widget |
| `ACTIVATION_CODE` | Segredo existente do ambiente. Preserve o valor usado na ativação |
| `RESEND_API_KEY` | Segredo com permissão de envio, somente no servidor |
| `RESEND_FROM` | E-mail simples. Para testes use `onboarding@resend.dev`. Em produção use remetente de domínio verificado |
| `RESET_ORIGIN` | Origem pública HTTPS fixa de confiança, sem caminho nem barra final, como `https://escritorio.example.org` |

No Codespaces, o segredo disponível para Node não é automaticamente um vínculo do Wrangler. Use `site/.dev.vars` local ignorado pelo Git com os oito valores de texto acima, um por linha no formato `NOME=valor`. Não exponha a chave em comandos, prints ou logs. Para usar a chave já cadastrada, execute o bloco abaixo na raiz **somente no Codespaces de teste**, com a porta 8790 privada. O exemplo exige TURNSTILE_SITE_KEY e TURNSTILE_SECRET nas variáveis do Codespace para o host encaminhado. Substitua `substitua@example.org` pelo e-mail da conta Resend antes de executar. Ele cria um arquivo novo com permissões restritas e recusa sobrescrever um arquivo existente.

```bash
node --input-type=module <<'NODE'
import {writeFileSync} from "node:fs";
import {randomBytes} from "node:crypto";
const {RESEND_API_KEY,CODESPACE_NAME,GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN}=process.env;
if(!RESEND_API_KEY?.startsWith("re_") || !CODESPACE_NAME || !GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN) throw Error("Confira o Codespace e o segredo.");
if(!process.env.TURNSTILE_SITE_KEY || !process.env.TURNSTILE_SECRET) throw Error("Configure o Turnstile de teste.");
const values = {
  MFA_KEY:randomBytes(32).toString("hex"),
  TURNSTILE_SITE_KEY:process.env.TURNSTILE_SITE_KEY,
  TURNSTILE_SECRET:process.env.TURNSTILE_SECRET,
  OFFICE_OWNER_EMAIL:"substitua@example.org",
  ACTIVATION_CODE:randomBytes(32).toString("hex"),
  RESEND_API_KEY,
  RESEND_FROM:"onboarding@resend.dev",
  RESET_ORIGIN:"https://"+CODESPACE_NAME+"-8790."+GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN
};
writeFileSync("site/.dev.vars",Object.entries(values).map(([k,v])=>k+"="+JSON.stringify(v)).join("\n")+"\n",{flag:"wx",mode:0o600});
NODE
```

Use esse bloco apenas para um D1 local novo. Se já tiver uma conta, mantenha o código de ativação original. Reinicie `npm run dev`. Abra `/area` pela porta 8790, clique em **Esqueci minha senha** e defina a primeira senha pelo e-mail. Entre e saia. Clique em **Esqueci minha senha**. Confira o destinatário e a origem do link. Use uma senha nova, verifique o aviso por e-mail e faça login novamente. Tente reutilizar o link original e confirme a rejeição. O Gmail do escritório só deve ser usado depois da aprovação do remetente. Desative o rastreamento de cliques no domínio de envio para preservar os links de acesso.

Em produção configure os valores na área de variáveis e segredos do Pages, restritos a produção. Confira o e-mail do titular e o domínio antes de habilitar o envio. Não copie o arquivo local para a hospedagem. Faça novo deploy das Functions junto com o site. A inicialização cria as tabelas de contas, sessões, eventos e recuperação. A tabela antiga é mantida. Para desativar a recuperação, remova a chave desse ambiente e reimplante.

### Comportamento e limites

- `POST /api/recuperar-senha` recebe `email` e retorna 202 sem confirmar cadastro ou entrega. O envio acontece em segundo plano. Consulte o painel do Resend se a mensagem não chegar. Não registre tokens.
- Até 8 pedidos por IP em 10 minutos, no máximo um envio por minuto e três por hora por conta. Um novo pedido não invalida links anteriores ainda válidos.
- O link contém 32 bytes aleatórios no fragmento da URL. A página remove o fragmento e mantém o token na memória até sair. Se recarregar, abra o link original novamente. O banco armazena somente o hash SHA-256 do token e os dados de validade.
- `POST /api/redefinir-senha` recebe `token` e `password` de 14 a 128 caracteres. Validade de 15 minutos. Uma troca concluída invalida os links e sessões da conta afetada na mesma transação. Falha no aviso posterior não desfaz a alteração.

## Painel publicado

Acesse /area para administrar novos projetos e parceiros na web. Não há cadastro público. Defina em produção o segredo ACTIVATION_CODE com pelo menos 24 caracteres aleatórios exclusivos. Guarde-o em local seguro mesmo após a ativação, pois ele participa da verificação da senha. Não coloque o valor no Git, logs, arquivos públicos ou prévias. Use uma senha distinta. Sem o segredo o painel fica bloqueado. O primeiro acesso em banco novo, convites e recuperação exigem envio configurado.

Vincule o D1 nayara-portfolio à variável DB somente em produção no Pages. As tabelas são inicializadas na primeira chamada. Faça uma nova implantação depois de configurar os vínculos. Publique com integração Git e Functions na pasta site/functions. O diretório de arquivos estáticos isolado não contém a API. Não compartilhe o D1 de produção com prévias de branches. Faça cópias de segurança do D1 antes de alterações estruturais.

A primeira imagem de cada novo projeto é a capa. Volte a rascunho para alterar as fotos. Novas publicações do painel entram na página inicial e no portfólio por meio da API. Os três projetos originais continuam gerenciados pelo arquivo de configuração abaixo. Apenas o material publicado deve ser disponibilizado em repositórios públicos.

O painel soma eventos por dia em horário de Brasília. Cliques representam intenção de abrir um endereço. A contagem não prova o envio de mensagens e pode incluir automação ou não registrar navegadores com proteção contra rastreamento.

# Nayara Leal · Publicação estática gratuita

A versão estática fica em `site/free` e reutiliza o acervo e o CSS de `site/app`. O aplicativo Next.js continua disponível para administração local. Alterações nos textos de apresentação devem ser refletidas em `site/free/home.html`.

## Cloudflare Pages

Conecte apenas este repositório e selecione a branch `main`. Escolha o tipo de projeto sem framework, raiz `site`, comando `npm run build:free`, diretório de saída `out/pages` e Node 24. Não use o adaptador de servidor do Next.js. Defina SITE_URL com a origem HTTPS pública sem barra final para manter links canônicos consistentes após novos deploys. Na ausência dela, o gerador usa CF_PAGES_URL. Se nenhuma existir, a indexação fica desativada.

Use `/admin/configuracoes` no aplicativo local autenticado para escolher os títulos, visibilidade, indexação e WhatsApp. Salve e envie as mudanças de `site/free/config.json` pela branch de publicação. A visibilidade atua na geração estática, sem apagar arquivos do histórico público. Nunca armazene fotos privadas neste repositório.

Em `site/free/config.json`, approved aceita os identificadores dos projetos autorizados de app/projects.ts. WhatsApp usa 55, DDD e celular sem separadores, pela variável WHATSAPP ou pelo campo whatsapp. Ausente, aparece só o Instagram. Nenhuma senha deve ser fornecida ao build da Cloudflare.

## Verificação no PowerShell

```powershell
cd site
npm.cmd ci
npx.cmd playwright install chromium
npm.cmd run build:free
npm.cmd run test:free
```

A prévia de testes em out/preview contém os três exemplos e um telefone de teste. Nunca publique essa pasta. A compilação pública inclui somente os projetos habilitados e as imagens institucionais.

## Painel e uploads

Para gerar uma cópia manual dos projetos publicados pelo painel local, configure o banco conforme abaixo, defina SITE_URL e rode `npm.cmd run export:free`. O comando grava em out/pages as fotos públicas e páginas dos projetos, sem incluir o banco, credenciais ou rascunhos. Use essa opção com um projeto de upload direto separado. A integração Git não acessa o banco local e não sincroniza esses arquivos. Uma nova exportação e publicação é necessária para cada mudança. Versões anteriores e cópias de terceiros podem reter fotos. Use somente fotos liberadas para divulgação pública.

---

# Nayara Leal Arquitetura

**Next.js · TypeScript · MySQL 8 · Desenvolvimento local**

A arquiteta pode preparar uma galeria, escolher a capa e conferir o resultado em uma prévia privada antes de liberar as imagens para os visitantes. Ao voltar um projeto para rascunho, o site também restringe o acesso às fotos.

<details>
<summary>Ver a fachada usada na abertura do site</summary>

![Fachada em destaque na página inicial](site/public/images/fachada.jpg)

</details>

## Como uma galeria chega ao visitante

```mermaid
flowchart TD
 A[Painel autenticado] --> B[Rascunho]
 B --> C[Prévia privada]
 C --> D[Publicar]
 D --> E[Portfólio público]
 E -->|Voltar a rascunho| B
```

O [fluxo de integração contínua](.github/workflows/verificar.yml) executa lint, tipos, testes unitários, migrações, build e testes em Chromium com MySQL descartável. Após o teste do painel, a integração cria 13 projetos temporários e valida duas páginas, 130 leituras de miniaturas e respostas HTML em loopback.

## Por onde começar

| Quero conhecer | Onde olhar | O que preciso |
| --- | --- | --- |
| A apresentação do escritório | [Página inicial](site/app/page.tsx) | Node.js 24 e npm |
| A gestão das galerias | [Painel privado](site/app/admin/) | MySQL configurado e conta local |
| O resultado da publicação | [Portfólio](site/app/portfolio/) | Banco migrado e um projeto publicado |

A página inicial apresenta serviços, método de trabalho e uma seleção provisória de projetos. O contato para orçamento é feito pelo Instagram [@arquitetanayaraleal](https://www.instagram.com/arquitetanayaraleal/).

O aplicativo Next.js fica em `site/`, que é a raiz da aplicação. A partir dessa pasta, instale as dependências, inicie o servidor e execute o build e os comandos do banco.

## Como rodar localmente

Com Node.js e npm instalados, abra o PowerShell na raiz do repositório e execute os comandos abaixo.

```powershell
cd site
npm.cmd ci
npm.cmd run dev
```

Abra [http://localhost:3000](http://localhost:3000) no navegador.

## Estrutura do site

- `site/app/page.tsx` contém as seções da página inicial.
- `site/app/globals.css` reúne os estilos do site.
- `site/app/projects.ts` contém a prévia provisória exibida na home.
- `site/app/portfolio/` exibe os projetos publicados e `site/app/admin/` contém o painel privado.
- `site/db/` contém a configuração do MySQL e as migrações.
- `site/public/images/` guarda as imagens usadas na página.

## Comandos do projeto

Execute os comandos abaixo a partir de `site/`.

| Comando | Função |
| --- | --- |
| `npm run lint` | Verifica o código com ESLint. |
| `npm run typecheck` | Verifica os tipos do TypeScript. |
| `npm run build` | Gera a versão de produção. |
| `npm run start` | Inicia a versão de produção após o build. |

## Banco MySQL local

A home usa o acervo provisório de `site/app/projects.ts` e roda sem banco. A base de dados usa MySQL 8.0 e o driver `mysql2`, compatível com o runtime Node.js do Next.js 16.4.6 instalado no projeto. O driver oferece pool de conexões, API de Promises e tipos TypeScript. A migração inicial fica em SQL. [Documentação do mysql2](https://sidorares.github.io/node-mysql2/docs/examples/connections/create-pool)

A migração cria `projetos` e `imagens_do_projeto`. Cada projeto tem slug único, categoria, descrição, posição de exibição, datas e status inicial de rascunho. As imagens guardam caminho, texto alternativo, posição, datas e tipo. Cada projeto aceita até uma capa e várias imagens de galeria. A migração cria apenas o esquema, sem inserir registros.

### Instalar e criar o banco

Use o Node.js 24 e instale o MySQL Community Server 8.0 com o cliente de linha de comando. Com o servidor local em execução, rode a partir da raiz do repositório.

```powershell
cd site
npm.cmd ci
$mysqlClient = 'C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe'
& $mysqlClient --host=127.0.0.1 --port=3306 --user=root --password --execute="CREATE DATABASE IF NOT EXISTS nayara_dev CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci"
```

Ajuste o caminho do executável e a porta se sua instalação usar outros valores. O cliente pede a senha no terminal. Para a migração inicial, use uma conta local que tenha permissão para conectar e criar tabelas e referências em `nayara_dev`.

### Configurar, testar e migrar

Ainda em `site/`, copie o exemplo e preencha `MYSQL_USER` e `MYSQL_PASSWORD` com as credenciais locais. O arquivo `.env.local` é ignorado pelo Git. Os scripts se conectam a `127.0.0.1`.

```powershell
if (!(Test-Path .env.local)) { Copy-Item .env.example .env.local }
notepad .env.local
npm.cmd run db:check
npm.cmd run db:migrate
```

`db:check` exibe o nome do banco selecionado e a versão do servidor. `db:migrate` aplica os arquivos SQL em ordem. As migrações atuais criam somente tabelas ausentes e preservam os projetos existentes.

## Painel privado local

### Iniciar o MySQL e criar a conta

Se o instalador do MySQL registrou o serviço padrão no Windows, verifique o estado dele no PowerShell. Se estiver parado, execute `Start-Service MySQL80` em um PowerShell com privilégios de administrador. Use o nome da sua instalação se for diferente.

```powershell
Get-Service MySQL80
```

Crie o banco e configure `.env.local` conforme a seção anterior. Com o PowerShell em `site/`, gere o hash de uma senha de 14 a 128 caracteres. O terminal oculta a digitação. Copie apenas o hash exibido.

```powershell
$senhaPainel = Read-Host 'Senha do painel' -AsSecureString
$codificacaoAnterior = $OutputEncoding
try {
    $OutputEncoding = [System.Text.UTF8Encoding]::new($false)
    ([System.Net.NetworkCredential]::new('', $senhaPainel)).Password | node db/admin-hash.mjs
} finally {
    $OutputEncoding = $codificacaoAnterior
    $senhaPainel.Dispose()
}
```

Em `.env.local`, preencha `ADMIN_EMAIL` com o e-mail escolhido pela Nayara, `ADMIN_PASSWORD_HASH` com o hash gerado e mantenha `ADMIN_ORIGIN=http://localhost:3000` para a execução local padrão. O painel aceita uma conta definida por esse arquivo. Para trocar a senha, gere outro hash, substitua o valor e reinicie o servidor Next.js. A troca invalida as sessões anteriores.

```powershell
npm.cmd run db:check
npm.cmd run db:migrate
npm.cmd run dev -- --hostname localhost --port 3000
```

Abra [http://localhost:3000/admin](http://localhost:3000/admin) e entre com o e-mail e a senha escolhidos. Use o mesmo endereço de `ADMIN_ORIGIN`. As sessões duram até oito horas e são revogadas ao sair. O login limita as tentativas no banco em janelas de dez minutos.

### Cadastrar o primeiro projeto

1. Em **Novo projeto**, preencha título, slug, categoria, descrição e ordem. Clique em **Criar rascunho**.
2. Envie uma foto por vez e descreva a imagem no campo de texto alternativo. Cada projeto aceita até 20 imagens estáticas JPEG, PNG ou WebP, de até 5 MB e 24 megapixels cada.
3. Escolha uma **Capa**. Ajuste a ordem e os textos das demais fotos e clique em **Salvar projeto**.
4. Abra **Pré-visualizar** para conferir a versão privada. A prévia usa os dados salvos.
5. Após aprovar o conteúdo, escolha **Publicado** e salve. Confira a página em [http://localhost:3000/portfolio](http://localhost:3000/portfolio). Para retirar o projeto, selecione **Rascunho** e salve novamente.

A Nayara precisa revisar títulos, categorias, descrições, escolha de capa, textos alternativos e autorização de uso das fotos antes de publicar. A seção provisória da home permanece em revisão. As imagens dessa seção não foram importadas para o portfólio.

### Arquivos e testes

Os uploads locais são convertidos para WebP e guardados em `site/.private-uploads/`, fora de `public/`. O MySQL guarda apenas os metadados. O Git ignora `.env.local` e a pasta de uploads. As rotas de imagens conferem a sessão do painel ou o status publicado no banco a cada pedido.

`npm.cmd test` roda testes de validação sem banco. Para repetir o teste no navegador, use uma instância local com um banco descartável migrado e uma conta de teste configurada. O teste cria projetos temporários, publica, edita e retira da publicação. Configure `ADMIN_TEST_EMAIL` e `ADMIN_TEST_PASSWORD` no ambiente do terminal de testes e rode `npm.cmd run test:e2e` com o site em execução. O teste usa Microsoft Edge por padrão, com perfis desktop e Pixel 7 emulado. Defina `ADMIN_TEST_ORIGIN` se o servidor de teste rodar em outra porta.

### Acesso pela internet

O armazenamento de arquivos desta etapa serve para desenvolvimento local. Para a Nayara usar o painel de outro dispositivo pela internet, será necessário hospedar o Next.js e o MySQL com conexões protegidas, configurar o domínio HTTPS em `ADMIN_ORIGIN`, guardar os segredos no ambiente da hospedagem e aplicar as migrações com backup. Por padrão o banco é local. Para banco externo, defina MYSQL_HOST com o nome DNS do servidor. O cliente exige TLS com validação de identidade e aceita uma CA em PEM em MYSQL_SSL_CA. O pool permite 8 conexões e fila de 64 por processo. Dimensione o total conforme o limite do provedor e o número de réplicas.

Para as fotos, use armazenamento de objetos privado e persistente com backup. Mantenha a entrega mediada pela aplicação para que retirar um projeto da publicação bloqueie também os pedidos das imagens. Antes de liberar o acesso, teste o fluxo em HTTPS, a restauração de banco e arquivos e a proteção das rotas administrativas no ambiente hospedado.

## Verificação antes do lançamento

O portfólio lista 12 projetos por página. Cada nova foto gera uma miniatura de até 800 px no maior lado. Arquivos antigos usam a imagem original até receberem uma miniatura. As duas versões continuam privadas no disco e passam pela verificação de publicação. Não habilite cache compartilhado nessas rotas sem testar a revogação.

Em dois terminais PowerShell na pasta `site`, com banco descartável migrado, rode `npm.cmd run build` e `npm.cmd run start -- --hostname 127.0.0.1` no primeiro. No segundo rode `node tests/carga-local.mjs`. A medição faz 10 pedidos por cliente em grupos de 5, 20 e 50 para cada página. O p95 é o tempo que abrange 95% das respostas. O teste não baixa fotos, CSS ou JavaScript e não representa capacidade em produção.

Antes de liberar o painel, configure armazenamento persistente privado, teste restauração das fotos e do MySQL e confira as permissões das imagens da home. Em homologação com HTTPS, simule visitas com galerias reais, meça erros, latência e saturação do banco, teste a retirada de projetos e prepare monitoramento e reversão da versão. Não use credenciais de produção no CI.

## Escritório digital (/area — Cloudflare Pages)

O painel da versão Cloudflare Pages tem navegação por áreas, resumo dos projetos e parceiros cadastrados no painel, pendências de fotos, busca de cadastros e audiência com totais e gráfico por dia. Os números são calculados com os registros efetivos do D1, sem dados ilustrativos. Os projetos estáticos antigos não entram nos totais de cadastros. Cliques não equivalem a contatos convertidos. As visitas são estimadas e o período usa o horário de Brasília.

No menu Projetos, clique em Novo projeto, preencha o nome e selecione as fotos antes de salvar. Você pode selecionar várias imagens JPEG, PNG ou WebP de até 15 MB cada, descrever cada imagem, retirar ou ordenar as imagens novas. O navegador redimensiona e comprime para WebP. O limite do projeto é 20 fotos. Salvar cria o rascunho e envia as fotos em sequência; a primeira foto enviada é a capa do novo projeto. Se o envio falhar, tente novamente sem recarregar a tela: o rascunho salvo mantém seu identificador para evitar duplicação e as fotos ainda pendentes ficam na memória da página. Reabra o rascunho para conferir as fotos efetivamente salvas. A seleção não sobrevive a fechar ou recarregar a página. A publicação continua separada do salvamento.

O administrador gerencia convites; a arquiteta publica projetos e parceiros e consulta audiência; colaboradores trabalham nos rascunhos, sem acesso a essas funções administrativas. Não há cadastro público. O controle de autorização continua do lado do servidor.

### Atualizar a cópia local

Pare o servidor com Ctrl+C, execute `git status` e preserve alterações locais antes de atualizar. Na branch de trabalho, execute `git fetch origin` e `git pull --ff-only` quando o upstream estiver configurado. Execute `npm run dev` na raiz e abra http://localhost:8790/area. Se faltar dependência, execute `npm run setup` antes de iniciar. Não apague `.wrangler/` nem `site/.dev.vars`: o banco e os segredos locais devem ser preservados. Não copie dados ou chaves de produção para testes.

Arquivos da implementação: `site/free/area.html` (estrutura e acessibilidade), `site/free/style.css` (estilos responsivos), `site/free/area.js` (navegação, métricas, miniaturas e envio), `site/functions/api/[[path]].js` (API e autorização), `site/free/test.mjs` e `site/free/test-team.mjs` (testes de navegador). Nenhuma dependência ou migração de banco adicional é necessária nesta etapa.

Gestão de obras, calendário e finanças são módulos futuros; o CRM e o cadastro de clientes estão descritos na seção própria. Dados privados desses módulos não devem ser expostos nas rotas públicas de portfólio. A versão Next.js/MySQL não foi alterada nesta etapa.

### Excluir projeto ou parceiro

No menu Projetos ou Parceiros, selecione um cadastro salvo e clique em **Excluir projeto** ou **Excluir parceiro**. Leia a confirmação antes de aceitar. Somente administrador e arquiteta podem excluir. A operação remove permanentemente o cadastro e suas fotos associadas em uma transação no D1, retira o item do acervo público e registra a ação no histórico de acessos. Não existe lixeira nesta versão. Para ocultar temporariamente um item publicado, prefira **Voltar a rascunho**. A API aceita somente POST autenticado, com identificador inteiro positivo, e mantém as verificações de origem e perfil.

### Qualidade automática das imagens do portfólio

Novos envios JPEG, PNG ou WebP de até 15 MB (até 60 megapixels) geram duas versões WebP no navegador: ampliação com até 3.200 px no maior lado e 1,5 MB; miniatura com até 900 px e 160 KB. O algoritmo tenta qualidade alta e reduz progressivamente a resolução quando necessário para respeitar o orçamento de bytes. Não aumenta artificialmente imagens pequenas, preserva a proporção e informa dimensões e tamanho antes do salvamento. A grade pública e o painel carregam miniaturas; ao abrir o projeto, o visitante carrega a versão maior. Os registros anteriores permanecem disponíveis com a versão já armazenada; reenvie os originais se desejar maior resolução. A tabela idempotente `photo_previews` guarda a miniatura, a inserção das duas versões é transacional e a exclusão da foto remove também a miniatura. Nenhuma chave ou serviço extra é exigido. Guarde os originais localmente; a versão WebP é otimizada com perdas e não é um backup. A ocupação do D1 aumenta com as fotos maiores; acompanhe a cota de armazenamento antes de ampliar o acervo.

A entrega HTTP das fotos converte o BLOB lido do D1 (array de bytes) em `Uint8Array` antes de criar a resposta WebP. O simulador SQLite dos testes reproduz a conversão do D1; os testes conferem os bytes integrais da imagem e da miniatura. Isso evita imagens quebradas apesar de o upload ter sido bem-sucedido; não requer recadastrar fotos salvas corretamente.

### CRM e clientes (Cloudflare Pages)

Na área privada, acesse **CRM e clientes** para registrar um potencial cliente manualmente. Informe nome, telefone/e-mail (opcionais), cidade/UF, tipo de projeto, origem, etapa, valor estimado em reais e próxima data de contato. Clique em **Salvar contato**. Selecione um registro para editar ou registrar uma anotação de atendimento. O histórico guarda criação, mudanças de etapa e anotações com data e conta responsável. O funil também funciona como filtro; selecione **Contrato fechado** para visualizar clientes convertidos. Pesquise por nome, cidade, estado, telefone, e-mail ou tipo de projeto.

A visão geral calcula indicadores com registros reais: contatos na etapa inicial, propostas e negociações, contratos fechados, soma de propostas estimadas das etapas abertas, conversão (fechados ÷ fechados e perdidos) e retornos de contatos em aberto com data até hoje (Brasília). Valores estimados não são faturamento ou receitas recebidas. Não há captação automática, envio de mensagens, integração financeira ou lembrete externo nesta etapa.

O módulo usa as tabelas novas e idempotentes `crm_contacts` e `crm_history`, sem alterar cadastros do portfólio. A API privada exige sessão e papel de administrador ou arquiteta; colaborador e visitante não podem consultar ou alterar contatos. As rotas GET `/api/crm` e `/api/crm-historico?id=...` consultam os dados; as operações POST `crm-salvar`, `crm-anotar` e `crm-excluir` usam a proteção de origem e a validação server-side. Valores são armazenados em centavos inteiros. O limite inicial é de 1.000 contatos, 200 anotações por contato e 100 registros exibidos no histórico. A exclusão exige confirmação e remove também o histórico individual por trigger; o registro de auditoria mantém somente o identificador do contato e a conta responsável. Não há lixeira. Evite inserir documentos, informações sensíveis ou dados pessoais que não sejam necessários ao atendimento. Antes de utilizar em produção, revise a base legal, prazos de retenção e acesso aos dados de clientes.

Arquivos principais: `site/lib/crm.mjs` (esquema, validação e ações), `site/functions/api/[[path]].js` (encaminhamento e autenticação), `site/free/area.html`, `area.js` e `style.css` (interface e métricas), `site/free/test-crm.mjs` e `site/tests/recovery.test.mjs` (regressão). As tabelas são criadas automaticamente ao iniciar a API. Nenhuma dependência extra é necessária.


## Atualização: portfólio, solicitações e gestão privada

A versão Cloudflare Pages/D1 usa as rotas públicas `/portfolio`, `/projeto?id=...` (projetos do painel), `/orcamento` e a área privada `/area`. O site Next.js/MySQL continua separado. A tela de método original foi preservada.

### Teste sem publicar

1. Na raiz, confira `git status` e faça `git fetch origin`. Se ainda não existir localmente, entre com `git switch --track origin/feature/redesign-editorial`; se existir, use `git switch feature/redesign-editorial` e `git pull --ff-only`.
2. Execute `npm run setup` se precisar das dependências. Execute `npm run dev` e acesse `http://localhost:8790`.
3. Faça login com as contas locais já configuradas. Não use senhas, segredos nem banco de produção para testar.
4. Cadastre/edite um projeto, categoria, fotos e publique localmente. Abra o projeto pelo portfólio, navegue pelas fotos e teste Escape e as setas. Se retornar o projeto a rascunho, a página/API públicas devem ficar indisponíveis.
5. Abra `/orcamento`, informe dados fictícios, aceite a autorização de contato e envie. O contato aparecerá na etapa Novo contato do CRM com origem Site e anotação contendo a descrição. O formulário limita envios repetidos e exige Turnstile nas origens não locais configuradas. Com `LEAD_NOTIFY_EMAIL` configurado, envia um aviso interno por e-mail somente para novos contatos válidos; sem essa configuração, apenas registra no CRM.
6. Em Obras e cronogramas, crie uma obra, vincule um contato se desejar, informe cidade, situação e datas. Adicione etapas e marque a conclusão; o percentual representa etapas concluídas, não medição física de obra. Arquive obras para manter os vínculos com o financeiro.
7. Em Financeiro, registre receitas e despesas em reais, vencimento e data de pagamento (vazia significa em aberto). O resumo do mês considera pagamentos realizados por data efetiva e previsão pendente por vencimento. Isso é controle gerencial manual, não contabilidade fiscal, emissão de notas nem integração bancária.
8. Administrador e arquiteta acessam as operações privadas; o colaborador permanece restrito a rascunhos. O formulário público não permite fornecer etapa ou valor de proposta; o servidor define a origem e etapa automaticamente.
9. Testes: dentro de `site/`, execute `npm test`, `npm run test:free` (com Chromium do Playwright instalado) e `npm run build:free`. O GitHub Actions também executa o fluxo em CI.

D1 cria as novas tabelas de obras, etapas e lançamentos automaticamente ao inicializar. A migração é aditiva, sem remover tabelas antigas. Use apenas o banco local até revisar e aprovar a versão. A página dinâmica genérica de projeto não entra no sitemap por enquanto; SEO individual dinâmico e auditoria Lighthouse em produção são etapas de validação posteriores.

### Visualização estática no celular (rede Wi-Fi privada)

Com o PC ligado, na raiz execute `npm run preview:mobile`. O terminal gera a prévia e mostra os endereços IPv4 locais. No celular conectado à mesma rede privada, abra o endereço exibido para o adaptador Wi-Fi. Se houver mais de um, use `ipconfig` para localizá-lo. Esta prévia **só serve os arquivos estáticos**, não o painel, CRM ou API do D1; encerre com Ctrl+C. Não abra portas no roteador. Para validar login, formulários e dados dinâmicos pelo celular, utilize uma prévia HTTPS autorizada e configurada, com banco de testes separado. Não flexibilize as proteções de autenticação para acesso pela rede local.


## Auditoria de experiência (Lighthouse)

No GitHub, abra **Actions → Auditoria de experiência** e selecione a execução do pull request. A auditoria gera relatórios HTML e JSON de seis páginas, com simulação de celular e desktop. O resumo apresenta desempenho, acessibilidade, boas práticas, LCP, TBT e CLS; o artefato `auditoria-lighthouse` contém os relatórios completos.

A prévia roda em `127.0.0.1:8791`, com SQLite descartável e projeto fictício. Não usa D1 remoto, segredos ou dados de clientes; não publica o site. As notas são medições de laboratório, não dados reais de visitantes. A revisão manual com teclado, leitor de tela, zoom e celular real continua necessária, assim como a auditoria da versão publicada (SEO e métricas de campo).


### Notificação interna de pedidos de orçamento

Configure `LEAD_NOTIFY_EMAIL` com o e-mail autorizado do escritório (em produção, `nayara@nayaralealarquitetura.com` depois de confirmar que a caixa existe). Use `RESEND_API_KEY` como segredo e `RESEND_FROM` como endereço de remetente autorizado. Para testes locais, deixe `LEAD_NOTIFY_EMAIL` vazio ou use apenas a caixa de testes autorizada com remetente de teste. Nunca use a chave de produção na prévia local. O aviso não contém nome, telefone, e-mail nem descrição do cliente; esses dados ficam no CRM. Ele é disparado em segundo plano somente depois da criação do contato, não em duplicatas ou honeypots. O histórico registra se a API aceitou o envio ou se houve falha; aceitação não confirma entrega na caixa de entrada. A falha de e-mail não apaga o pedido. Não há resposta automática ao visitante nesta etapa. Os testes simulam a API e não enviam mensagens reais.

### Gestão integrada: planejamento, preços e contratos

O menu do escritório agrupa Comercial, Projetos e operações, Financeiro, Site e marketing e Configurações. Arquiteta e administrador podem usar a gestão; colaborador continua restrito aos rascunhos de portfólio. Os dados são privados, persistidos em D1 por tabelas aditivas e não são enviados às páginas públicas.

1. Em **Configurações**, informe o nome gerencial do escritório, saldo inicial (no começo da data indicada), custo por hora, margem e estimativa tributária confirmada pelo contador. Campos de percentuais vazios significam desconhecidos. Não é necessário preencher o regime para usar os demais módulos.
2. Em **Precificação**, some custos fixos, variáveis e investimentos amortizados por mês e divida pelas horas produtivas. Informe horas e custos exclusivos do projeto. O preço sugerido é custo / (1 - margem - estimativa de tributos), com arredondamento para cima em centavos. Os percentuais são da venda, não markup sobre custo. É uma simulação gerencial, não apuração fiscal. Use o botão para preencher uma nova proposta e revise antes de salvar.
3. Em **Propostas**, salve a proposta como aceita apenas após confirmação do cliente. Após conferir se as parcelas não foram registradas manualmente, escolha quantidade (1 a 24) e primeiro vencimento e confirme a conversão. O sistema cria uma obra privada, parcelas de honorários e registro interno do contrato em uma única transação, sem assinatura jurídica. O centavo residual é distribuído nas primeiras parcelas e dias inexistentes ajustados ao último dia do mês. Uma proposta convertida fica bloqueada para edição/exclusão e não pode ser convertida novamente. Alterações financeiras posteriores exigem revisão manual; não constituem aditivo contratual.
4. Em **Obras**, adicione o modelo de etapas de arquitetura ao projeto privado (sem datas automáticas). Defina prazos individualmente. O modelo não publica fotos nem projeto no site.
5. Em **Financeiro**, as telas de contas a receber, a pagar e impostos são filtros do mesmo livro de lançamentos. Na tela Impostos, registre apenas tributos confirmados com categoria Impostos; CAU, RRT e contador são outras despesas. Vencimentos em aberto aparecem no sino. Pagamento e valor efetivo são manuais.
6. Em **Planejamento**, cadastre metas de entrada, saída e reserva para cada mês. A reserva é meta, não despesa. A projeção usa o saldo informado, pagamentos até hoje e lançamentos em aberto; vencidos são incluídos no mês corrente. As metas não são somadas à projeção para evitar duplicidade. Sem saldo inicial, a projeção acumulada fica indisponível. Não confunda saldo gerencial com extrato bancário ou lucro contábil. A tabela mostra 12 meses a partir do atual; a seleção permite consultar/editar metas de outros meses.
7. O PDF existente de propostas permanece disponível. O layout completo do PowerPoint e a importação de históricos dependem de revisão e confirmação das informações do escritório; não coloque planilhas de clientes no GitHub. Nenhum arquivo privado foi integrado aos dados de demonstração.

Teste isolado: `cd site && node --test tests/management.test.mjs`. Teste interativo: na raiz, `npm run setup` (se necessário) e `npm run dev`; acesse `http://localhost:8790/area` usando o D1 local e as contas de teste existentes. Não use o banco de produção para testes.

### Manutenção e continuidade

Consulte [docs/OPERACAO-E-MANUTENCAO.md](docs/OPERACAO-E-MANUTENCAO.md) para a rotina de revisão, critérios de publicação, capacidade, backups e recuperação. O Dependabot propõe atualizações após integração à branch padrão.

Para exportar, criptografar e testar recuperação do D1, consulte [docs/BACKUP-D1.md](docs/BACKUP-D1.md). A ferramenta local não acessa a Cloudflare; exportação e armazenamento externo devem ser autorizados e configurados separadamente.
