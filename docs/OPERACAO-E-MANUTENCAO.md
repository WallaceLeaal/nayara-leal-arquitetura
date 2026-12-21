# Operação e manutenção — Nayara Leal Arquitetura

Meta: manter o sistema disponível, recuperável e auditável durante 2027–2028 e além. Não é uma garantia de disponibilidade nem substitui manutenção. O site público e o escritório privado têm riscos diferentes: priorize integridade e confidencialidade dos dados do escritório.

## Antes de publicar uma versão

- [ ] GitHub Actions verde (testes e previa-local). Não desabilitar verificações para liberar um release.
- [ ] Pull request revisado; verificar alterações de dependências e migrações. Usar squash and merge e exigir testes no ruleset da main.
- [ ] Verificar em prévia separada da produção, com D1 distinto, contas fictícias e chaves de teste. Não usar dados de clientes.
- [ ] Testar login e recuperação, permissões de colaborador, CRM, propostas, parcelas, obras, imagens, financeiro, relatórios, navegação mobile e envio de orçamento. Confirmar entrega real do Resend apenas com destinatários autorizados.
- [ ] Exportar backup do D1 antes de alteração de dados ou esquema. Identificar o último release saudável pelo commit e pelo deployment.
- [ ] Confirmar que o domínio, HTTPS, e-mail e segredos estão configurados. Não alterar registros MX/SPF/DKIM/DMARC sem verificar o provedor do e-mail atual.
- [ ] Publicar na produção apenas após aprovação de Wallace/Nayara. Conferir os mesmos caminhos essenciais após a publicação.

## Rotina recomendada

| Frequência | Atividade |
| --- | --- |
| Diária | Conferir avisos de erros/indisponibilidade e de consumo; verificar se backups agendados, quando configurados, realmente chegaram. |
| Semanal | Revisar dependências e alertas de segurança, executar GitHub Actions, conferir espaço disponível no D1. |
| Mensal | Validar dados financeiros, revisar acessos, atualizar dependências não críticas mediante testes, testar restauração de uma cópia em ambiente separado. |
| Trimestral | Recuperação simulada, revisar capacidade e custos, revisar domínio e validade da configuração dos serviços externos. |
| Anual | Rever runtime Node, compatibilidade Cloudflare, dependências com fim de suporte, requisitos de negócio, privacidade e política de retenção. |

Dependabot está configurado para propor atualizações de npm semanalmente e GitHub Actions mensalmente. A configuração passa a operar na branch padrão após a integração, conforme suporte e ajustes do repositório. Não habilitar merge automático de atualizações sem revisão. A funcionalidade de backup agendado e monitoramento externo ainda precisa ser aprovada/configurada; este documento não pressupõe que estejam ativos.

## Capacidade e crescimento

O código atual impõe limites de 2.000 lançamentos financeiros, 500 obras e 500 propostas. O painel financeiro avisa a partir de 1.600 lançamentos (80%). Com 100 lançamentos/mês, 2.000 podem ser alcançados em 20 meses. Esses são limites da implementação, não quotas do Cloudflare. Antes de atingir 80%, planejar paginação, filtros no servidor, agregações SQL, índices e testes com volume de dados representativo. Não excluir histórico para contornar limitações. A versão de imagens usa D1; acompanhar o tamanho e avaliar um armazenamento de objetos separado para arquivos grandes antes de atingir limites (não usar links públicos para documentos privados).

## Backup e recuperação

O utilitário de criptografia, verificação e extração local está documentado em [BACKUP-D1.md](BACKUP-D1.md); automação diária e teste de importação no D1 remoto isolado continuam pendentes.

1. Confirmar no Cloudflare a conta correta, o projeto e o identificador do D1 de produção. Não confundir com o ambiente local/prévia.
2. Fazer exportação independente, por exemplo com Wrangler na pasta de configuração correta: `npx wrangler d1 export NOME_DO_BANCO --remote --output CAMINHO_PRIVADO_DO_BACKUP.sql`. Substituir os marcadores e guardar fora do repositório. Use uma conta autorizada. A exportação contém dados pessoais e financeiros; armazenar criptografada com acesso restrito. Não enviar por e-mail nem publicar no GitHub.
3. Definir retenção de acordo com as necessidades do escritório e privacidade; como meta inicial, backup diário com retenção de 30 dias e cópias mensais revisadas. Automatização e armazenamento ainda precisam ser configurados. Guardar chaves de recuperação separadamente.
4. Restaurar uma cópia em D1 de testes vazio e conferir integridade, contagens e uma amostra autorizada de registros. Não restaurar diretamente em produção como treino.
5. Em caso de falha de código, suspender publicação e retornar ao último deployment de produção disponível (ou reimplantar o commit conhecido). Rollback de código não desfaz alterações em banco.
6. Se houver corrupção ou exclusão, preservar o estado atual antes de recuperar. O Time Travel do D1 atual oferece 7 dias no Free e 30 no Paid para bancos compatíveis; uma restauração em produção pode apagar alterações posteriores ao ponto escolhido. Confirmar perdas, obter aprovação e seguir o procedimento oficial. Não prometer recuperação sem um teste efetivo.
7. Após qualquer recuperação, verificar dados, login e fluxo de negócio e registrar o ocorrido.

Meta operacional a validar com o escritório: perda máxima tolerável de 24 horas de dados e recuperação em até 4 horas. Esses são objetivos, não SLA; exigem backup diário verificado, acesso à conta, responsável disponível e teste de recuperação. Sem essas condições não prometer prazos.

## Documentação oficial

- Cloudflare D1 Time Travel: https://developers.cloudflare.com/d1/reference/time-travel/
- Exportação D1: https://developers.cloudflare.com/d1/best-practices/import-export-data/
- Cloudflare Pages rollback: https://developers.cloudflare.com/pages/configuration/rollbacks/
- Compatibility dates: https://developers.cloudflare.com/workers/configuration/compatibility-dates/
- Dependabot: https://docs.github.com/en/code-security/how-tos/secure-your-supply-chain/secure-your-dependencies/configure-version-updates

## Em caso de falha

Registrar horário, release, ambiente, comportamento esperado e observado; não colocar senhas ou dados de clientes no registro. Checar CI e logs; reproduzir com dados fictícios, escrever teste de regressão, corrigir e publicar apenas depois de passar nas verificações. Evitar alterar produção diretamente para “ver se funciona”. Sempre preservar o histórico.
