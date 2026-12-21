# Backup e recuperação do D1

Este procedimento protege exportações completas do D1 com AES-256-GCM e verifica a recuperação em SQLite em memória. Sem dependências novas de npm. Requer Node.js 24 atualizado (mínimo 24.10 para o autorizador SQLite). O limite local de SQL é 128 MiB por exportação, deliberadamente conservador porque a validação trabalha em memória; não é a quota do D1. Verifique o tamanho antes de adotar o procedimento na rotina. Se próximo do limite, implementar processamento de arquivos grandes e/ou mover imagens para armazenamento de objetos antes de confiar neste mecanismo.

**Não é backup agendado.** Ainda precisa escolher armazenamento autorizado, validar uma exportação real e configurar a rotina. O teste automatizado utiliza apenas dados fictícios, incluindo BLOBs de fotos; não configura, lê ou escreve o D1 remoto. Os comandos abaixo são para execução manual pelo dono do ambiente.

## 1. Preparar pastas privadas no Windows

No PowerShell, a partir da raiz do Git:

```powershell
$base = Join-Path $env:LOCALAPPDATA "NayaraBackup"
$work = Join-Path $base "temporario"
$vault = Join-Path $base "criptografados"
$keys = Join-Path $base "chaves"
New-Item -ItemType Directory -Force -Path $work,$vault,$keys | Out-Null
$key = Join-Path $keys "escritorio.naykey"
node site/scripts/backup-d1.mjs key "$key"
```

Gere a chave **uma única vez**. Ela tem 32 bytes aleatórios, não é senha; perder a chave torna a cópia irrecuperável. Mantenha uma cópia de recuperação com acesso restrito e separada dos arquivos de backup. Não coloque a chave no ChatGPT, GitHub, e-mail ou na mesma pasta sincronizada das cópias. Mantenha as pastas temporárias e de chaves protegidas por permissões da conta e criptografia de disco (por exemplo BitLocker, quando disponível); o modo 0600 dos arquivos não configura permissões NTFS automaticamente. O script rejeita caminhos dentro do repositório e não sobrescreve chaves, backups nem SQL recuperado.

## 2. Verificar o banco e exportar

Primeiro, autorize Wrangler na conta Cloudflare de desenvolvimento correta e confira o projeto. Pare se o nome/ID não corresponder ao banco que pretende exportar. Não use o ID placeholder do desenvolvimento. Antes de trabalhar com dados reais, aplique o mesmo procedimento em D1 de prévia, com dados fictícios, usando configuração e conta autorizadas.

```powershell
npx --yes wrangler@4.175.0 d1 list
```

Após identificar o banco correto, execute (substitua o marcador pelo nome real). A operação exporta, não restaura:

```powershell
$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$sql = Join-Path $work "nayara-export-$stamp.sql"
$archive = Join-Path $vault "nayara-$stamp.naybak"

npx --yes wrangler@4.175.0 d1 export NOME_REAL_DO_D1 --remote --output "$sql"
if ($LASTEXITCODE -ne 0) { throw "Exportação falhou; não prossiga." }
```

O SQL temporário contém dados sensíveis, incluindo cadastros, informações financeiras e material de autenticação; não usar pasta pública/sincronizada. O ambiente D1 deve ter a estrutura completa atual da aplicação; a ferramenta falha se faltarem tabelas essenciais, se SQL estiver incompleto ou se a integridade SQLite falhar. Uma exportação parcial ou de uma versão antiga do esquema não é declarada backup completo.

## 3. Criptografar e verificar

```powershell
node site/scripts/backup-d1.mjs seal "$key" "$sql" "$archive"
if ($LASTEXITCODE -ne 0) { throw "Backup não concluído." }
node site/scripts/backup-d1.mjs verify "$key" "$archive"
if ($LASTEXITCODE -ne 0) { throw "Verificação falhou." }
```

Copie somente o arquivo .naybak para um volume externo ou armazenamento autorizado (por exemplo pasta privada do Google Drive de titularidade de Nayara). Não copiar .naykey nem .sql para a mesma pasta. Verifique a cópia baixada/externa com a chave local usando o comando verify. Só após verificar essa segunda cópia e confirmar a retenção pretendida, remova o SQL temporário:

```powershell
Remove-Item -LiteralPath "$sql"
```

Excluir arquivo não garante apagamento seguro do disco; por isso use armazenamento temporário criptografado. Não apague originais por engano.

Formato: cabeçalho versionado, nonce aleatório de 96 bits, AES-256-GCM com tag de 128 bits, cabeçalho autenticado. Chaves novas devem ser geradas pelo utilitário; nunca reutilize as chaves para outros fins. O script valida a exportação por restauração em memória, checa integridade SQLite, integridade referencial e existência das tabelas essenciais. Isso não prova que todos os registros de produção foram exportados; na primeira execução compare contagens e totais com o banco de origem sem alterações simultâneas. A autenticação garante que o arquivo permaneceu íntegro sob a chave usada, não que toda regra de negócio esteja correta.

## 4. Simular recuperação

```powershell
node site/scripts/backup-d1.mjs verify "$key" "$archive"
```

O teste cria um banco SQLite exclusivamente em memória, bloqueia ATTACH/DETACH, extensões, tabelas virtuais e PRAGMAs perigosos. Nenhum banco remoto é tocado. A ferramenta não executa SQL antes de autenticar o arquivo criptografado.

Quando for necessário recuperar SQL para uma restauração autorizada:

```powershell
$restore = Join-Path $work "nayara-restored-$stamp.sql"
node site/scripts/backup-d1.mjs extract "$key" "$archive" "$restore"
if ($LASTEXITCODE -ne 0) { throw "Recuperação local falhou." }
```

O destino deve ser um SQL novo, fora do Git. Confirme que está em armazenamento protegido. Para testar compatibilidade com D1 real, use um banco de recuperação isolado e vazio, não o D1 de produção nem o de testes usado por outras pessoas. A importação remota precisa de autorização separada e revisão do alvo e esquema. Não vincule um banco restaurado com sessão/token de produção a uma prévia acessível; invalidar sessões e links de recuperação, revisar chaves e contas antes de disponibilizar. Segredos de ambiente como os da autenticação e do Resend não estão no SQL: manter acesso de recuperação e inventário em cofre separado, conforme o manual de acesso.

Após recuperação, verificar contagens, financeiro, projetos, imagens, permissões e recuperação de senha. Restaurar produção exige plano de incidente, cópia atual e autorização, pois pode perder alterações recentes. O Time Travel do D1 e o rollback do Pages são mecanismos distintos.

## 5. Teste automatizado

```powershell
node --test site/tests/backup.test.mjs
```

Inclui dados fictícios, fotos BLOB, corrupção, chave errada, SQL incompleto, acesso externo bloqueado, integridade referencial e proteção contra sobrescrita. Só após a primeira restauração em D1 isolado, definir uma rotina diária e verificar cópia externa + alerta de falha. Não guardar dados reais em artefatos do GitHub Actions.

Referências: https://developers.cloudflare.com/d1/best-practices/import-export-data/ e https://developers.cloudflare.com/d1/reference/time-travel/.
