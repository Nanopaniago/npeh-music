# nPlay by Digital NPEH (Pobrefy)

O Downtify e o Swing Music numa só app, ao estilo Spotify, alojada no teu DietPi.

- **Downloads**: pesquisa por nome de música, álbum ou artista (com pré-visualização de 30 s) ou cola links do Spotify. O spotDL descarrega e a biblioteca atualiza-se sozinha. Nunca descarrega duas vezes a mesma música.
- **Qualidade**: por defeito guarda o áudio original do YouTube (Opus) sem o reconverter. Também há M4A, MP3, OGG, FLAC e WAV nas Configurações.
- **Capa e letra**: a capa vem embutida em todos os ficheiros e a letra (sincronizada, quando existir) é gravada nas tags e num `.lrc`. O ecrã "Agora a tocar" mostra a letra a acompanhar a música.
- **Vídeos curtos (estilo Canvas)**: o Spotify não partilha os seus Canvas, por isso o Pobrefy cria um parecido para cada música. São 8 segundos do videoclipe oficial no YouTube, sem som, na vertical e em loop, e os vídeos parados são ignorados. No telemóvel ocupam o ecrã inteiro, como no Spotify. Um `canvas.mp4` na pasta do álbum, ou `Título.canvas.mp4` ao lado da música, tem prioridade.
- **Playlists sincronizadas**: cola o link de uma playlist do Spotify ou do Deezer em Downloads. O Pobrefy cria a playlist, descarrega só o que falta e vigia a original de X em X horas: as músicas novas entram e as removidas saem.
- **Offline**: guarda músicas, álbuns e playlists no dispositivo e toca sem internet.
- **Dispositivos**: controla a reprodução de outro dispositivo (telemóvel ↔ computador), como o Spotify Connect. Sobe e baixa o volume dele (botões − / + no menu de dispositivos e no ecrã "Agora a tocar") e desliga um dispositivo da rede com o ✕: ele para de tocar e só volta a ligar quando alguém tocar no ecrã dele.
- **Downloads sempre inteiros**: cada download acontece numa pasta escondida (`.nplay-staging`) e só entra na biblioteca depois de verificado. O ficheiro é descodificado até ao fim e a duração é comparada com a original. Se vier cortado, é apagado e descarregado outra vez (até 3 tentativas). Um reinício a meio nunca deixa ficheiros incompletos.
- **Organização**: ficheiros em `Artista/Álbum/NN - Título`. Cada música é arrumada numa família de géneros (etiquetas do ficheiro + Deezer) e ganha a data de lançamento. Há uma página de Géneros, "Lançamentos recentes" no início, e cada artista mostra primeiro o último lançamento, as músicas mais recentes e os lançamentos que ainda não tens (prontos a descarregar).
- **Novos lançamentos**: de 12 em 12 horas o nPlay vê no Deezer se os artistas da tua biblioteca lançaram algo nos últimos 45 dias. Aparece um banner no início ("Ouvir agora" descarrega e começa a tocar assim que estiver pronto) e um ponto no Início. Em Configurações podes ligar o download automático dos lançamentos.
- **Identificar música** (tipo Shazam): botão "Identificar" no topo. Abre um ecrã inteiro que ouve o microfone durante até 18 segundos e reconhece a música pelo catálogo do Shazam. Mostra a capa, o artista e botões para tocar, ouvir a prévia ou descarregar, e guarda o histórico.
- **Top 100 Global**: junta os três rankings mundiais oficiais (Spotify Top 50 Global, Apple Music Top 100: Global e Deezer Top Mundial) num só, atualizado de 6 em 6 horas. Mostra o que já tens (toca logo) e descarrega o que falta com um botão.
- **Perfil do artista**: foto, resumo da história (Wikipédia), marcador de género, as 6 mais tocadas (com "Ver todas"), "Rádio de …" (todas as músicas aleatórias, misturando álbuns, em loop), último lançamento e discografia.
- **Visual Liquid Glass**: fundo vivo com grão, painéis e botões de vidro, widgets coloridos no início e barra flutuante no telemóvel.
- **Tocar um artista**: toca todas as músicas dele, em ordem aleatória e em loop.
- **A música não para sozinha**: se a ligação falhar ou o áudio encravar, o player volta a pedir a música e continua no mesmo segundo, em vez de saltar ou parar.
- **Músicas repetidas**: em Configurações → Biblioteca → Analisar. Mostra cada música que existe mais de uma vez, com o formato, a qualidade, o tamanho e o uso de cada cópia, e sugere qual manter. As playlists, os gostos e o histórico passam para a cópia que fica e as outras vão para a pasta `.pobrefy-lixo` (dentro da pasta da música), de onde podes recuperá-las até esvaziares o lixo.
- **Visual**: identidade nPlay (logo nova; paleta Klein Blue, Citric, Aquamarine, Fuchsia e Tangerine sobre fundo escuro), glow subtil na cor da música que está a tocar e animações suaves (desligam-se sozinhas com "reduzir movimento" no sistema).
- **Reprodução contínua (rádio automática)**: quando a fila acaba, a música não para. O Pobrefy continua com músicas do mesmo género e do mesmo artista, e das playlists onde elas estão, com as tuas mais tocadas a aparecer mais vezes, em ordem aleatória e sem repetir o que acabou de tocar. Também há "Iniciar rádio" numa música e "Rádio" num artista.
- **Atalhos de playlists**: botão + em cada música, no player e nos álbuns, artistas e playlists. O seletor tem pesquisa e cria logo uma playlist com o nome que escreves. Há seleção múltipla (Ctrl/Cmd/Shift + clique) com uma barra de ações, podes arrastar músicas para uma playlist da barra lateral (ou para o + para criar uma nova) e há "Guardar a fila como playlist". As playlists nunca ficam com músicas repetidas.
- **Streaming**: início, pesquisa, álbuns, artistas, playlists, "Músicas de que gostas", fila, aleatório, repetir, crossfade e controlos no ecrã de bloqueio.
- **PWA**: instala-se no telemóvel e funciona através do Cloudflare Tunnel, protegida por login.
- **Leve**: um único container com FastAPI e SQLite, limitado a 512 MB de RAM no compose.

A pesquisa e as pré-visualizações usam a API pública do Deezer e as letras vêm do LRCLIB (ambos grátis, sem chave). Os downloads continuam a vir do YouTube, através do spotDL.

---

## 1. Antes de começar: descobrir a pasta de música atual

O Pobrefy reutiliza os ficheiros que já tens. Para descobrires onde estão:

```bash
docker inspect downtify --format '{{range .Mounts}}{{.Source}} -> {{.Destination}}{{"\n"}}{{end}}'
docker inspect swingmusic --format '{{range .Mounts}}{{.Source}} -> {{.Destination}}{{"\n"}}{{end}}'
```

(Se os nomes dos containers forem outros, vê-os com `docker ps`.)

Usa a pasta de origem (`Source`) dos downloads do Downtify. Em princípio é a mesma que o Swing lê.

## 2. Instalar

```bash
# copia a pasta npeh-music para o servidor, por exemplo:
scp -r npeh-music dietpi@192.168.1.81:/opt/

ssh dietpi@192.168.1.81
cd /opt/npeh-music
cp .env.example .env
nano .env                       # define APP_PASSWORD (e, de preferência, as credenciais Spotify)
nano docker-compose.yml         # troca /mnt/dietpi_userdata/music pela pasta do passo 1
docker compose up -d --build
```

Abre `http://192.168.1.81:8800`. A primeira leitura da biblioteca é feita ao arrancar; com alguns milhares de faixas demora um ou dois minutos.

**CasaOS:** também podes usar *App Store → Custom Install → Import* e colar o `docker-compose.yml`. Primeiro tens de construir a imagem com `docker compose build` no terminal, porque a imagem é local.

## 3. Desligar o Downtify e o Swing Music

Quando confirmares que está tudo a funcionar:

```bash
docker stop downtify swingmusic
# depois de uns dias sem problemas:
docker rm downtify swingmusic
```

As playlists do Swing não são importadas. Os ficheiros de música ficam exatamente onde estavam.

## 4. Acesso fora de casa (Cloudflare Tunnel)

No painel Zero Trust → Networks → Tunnels → o teu túnel → *Public Hostname*:

| Subdomínio | Domínio | Serviço |
|---|---|---|
| `music` | `digitalnpeh.xyz` | `http://localhost:8800` |

Depois, no telemóvel, abre `https://music.digitalnpeh.xyz`:

- **Android (Chrome):** menu ⋮ → *Instalar app*
- **iPhone (Safari):** Partilhar → *Adicionar ao ecrã principal*

> Define sempre `APP_PASSWORD` antes de expor a app. Para uma camada extra, podes pôr o subdomínio atrás do Cloudflare Access (login por e-mail).

## 5. Configuração (`.env`)

| Variável | Para que serve |
|---|---|
| `APP_PASSWORD` | Palavra-passe de acesso. Se ficar vazia, o login fica desligado (usa só em rede local). |
| `SPOTIFY_CLIENT_ID` / `SECRET` | Credenciais próprias da Spotify API, que evitam erros de *rate limit*. Cria-as em developer.spotify.com. |
| `SPOTDL_OUTPUT` | Modelo inicial das pastas. Depois muda-se nas Configurações. |
| `SPOTDL_EXTRA_ARGS` | Argumentos extra, por exemplo `--cookie-file /data/cookies.txt` para usar a qualidade do YouTube Music Premium. |
| `UPDATE_YTDLP` | Atualiza o yt-dlp a cada arranque (`1`). Resolve a maioria das falhas de download. |

## 6. Atualizar o Pobrefy

```bash
cd /opt/npeh-music
git pull
docker compose up -d --build
```

## 7. Manutenção

```bash
docker compose logs -f              # ver o que se passa
docker compose up -d --build --pull always   # atualizar spotDL e as dependências
```

- Se puseres ficheiros manualmente na pasta, clica em **Atualizar biblioteca** no topo da app.
- Se um download falhar, abre o **Registo** no cartão desse download. Na maioria dos casos basta reiniciar o container, para atualizar o yt-dlp, e tentar outra vez.
- Músicas repetidas: Configurações → Biblioteca → **Analisar**. O que removeres fica em `.pobrefy-lixo` até carregares em **Esvaziar lixo**.
- Cópia de segurança: a pasta `./data` guarda as playlists, os gostos e o histórico. A música está na tua pasta de música.

## Atalhos

- `Espaço` → reproduzir/pausar
- `Alt + ←/→` → faixa anterior/seguinte
- Duplo clique numa faixa → tocar
- Botão direito numa faixa → menu (fila, playlist, gosto, ir para o álbum/artista)

## Estrutura

```
app/
  main.py        API (biblioteca, streaming com Range, playlists, downloads, login)
  scanner.py     lê tags e capas com mutagen → SQLite
  downloader.py  fila de downloads do spotDL (um de cada vez)
  duplicates.py  deteção e remoção de músicas repetidas (com lixo recuperável)
  db.py, config.py
  static/        interface (HTML/CSS/JS sem build), service worker, ícones
```

## Controlo remoto, offline e Cloudflare

- **Dispositivos**: usa o WebSocket `/api/ws`. O Cloudflare Tunnel deixa-o passar sem configuração extra.
- **Offline**: as músicas guardam-se na cache do browser de cada dispositivo. No iPhone, instala a app no ecrã principal para o iOS não apagar a cache.
- O dispositivo que recebe a reprodução tem de ter o Pobrefy aberto e ter tido pelo menos um toque no ecrã, porque os browsers bloqueiam áudio sem interação.

## Várias contas

- A conta original é o administrador: utilizador **`nano`**, com a palavra-passe que já existia (`APP_PASSWORD`).
- Em **Configurações → Utilizadores** o administrador cria contas (nome, utilizador, palavra-passe, opção de administrador), muda palavras-passe e apaga contas.
- Cada pessoa tem os seus gostos, playlists, histórico, estatísticas, músicas identificadas e dispositivos do controlo remoto. A biblioteca de música e os downloads são partilhados.
- Só os administradores mudam as definições do servidor, apagam duplicados, esvaziam o lixo e criam contas. Cada pessoa pode mudar o seu nome e a sua palavra-passe.
- Mudar a palavra-passe termina as sessões dessa conta noutros dispositivos.

## Prioridades e fontes dos downloads

1. **Música + capa** têm sempre a vez. Os pedidos feitos à mão passam à frente das playlists monitorizadas e dos lançamentos automáticos.
2. **Letras e vídeos curtos** só são procurados quando a fila de músicas está vazia (e só se existirem).
3. **O resto** (géneros/datas, novos lançamentos, verificação das playlists, releitura da pasta) espera que o servidor fique livre.

Fontes de áudio, por ordem: spotDL (YouTube Music → YouTube) e, para o que falhar (vídeo com restrição de idade, sem resultados, Spotify a limitar), uma fonte própria com yt-dlp que procura vários candidatos no YouTube Music, YouTube e SoundCloud, escolhe pela duração do Deezer, salta os bloqueados e embute capa, álbum, número e data do Deezer. Todos os ficheiros continuam a ser verificados (descodificados até ao fim) antes de entrarem na biblioteca.

Se o spotDL ficar 10 minutos sem dar sinal, é terminado e a música passa à fonte alternativa — a fila nunca fica parada.

## Segurança e manutenção (revisão de nov/2026)

- Cada conta só consegue ver e alterar as suas playlists e playlists monitorizadas.
- As ações do servidor (atualizar o yt-dlp, reler a pasta, apagar o histórico do spotDL, gerar todos os vídeos curtos, letras em massa, cookies, definições) são só para administradores.
- O login bloqueia o IP durante 15 minutos depois de 8 tentativas falhadas. O cookie de sessão é `Secure` quando o acesso é por HTTPS.
- O WebSocket do controlo remoto recusa ligações vindas de outros sites. As respostas levam cabeçalhos de segurança (`nosniff`, `SAMEORIGIN`, …).
- Os pedidos de download nunca podem ser lidos como opções do spotDL.
- spotDL, yt-dlp e ffmpeg correm com prioridade baixa (`nice`) para a app responder sempre.
- Manutenção diária automática (com a fila vazia): histórico com mais de 1 ano, registos de downloads antigos, vídeos curtos de faixas apagadas, `PRAGMA optimize` e compactação do WAL.
- O container usa DNS 1.1.1.1/8.8.8.8 (o do router falhava e deixava capas e prévias por carregar). A pasta de música vem de `MUSIC_HOST` no `.env`.
- As prévias do Deezer passam por `/api/preview/{id}`, que pede sempre um link novo (os do Deezer expiram em 15 min). Quando o Deezer não tem a faixa, a capa e a prévia vêm do iTunes.

## Proteção contra o disco desligado (dez/2026)

- Se a pasta de música estiver inacessível, ou se de repente faltar mais de 30% das músicas, a leitura é cancelada e **nada é removido** da biblioteca (antes, um disco USB desligado fazia a app apagar todas as músicas e, com elas, gostos, letras e vídeos curtos).
- Os números das músicas e dos álbuns nunca são reutilizados, por isso uma capa ou vídeo curto nunca aparece noutra música.
- Cópia de segurança diária da base de dados em `data/backups/` (as últimas 7).

## Zonas com pouca rede e transições (dez/2026)

- A app guarda no telemóvel a música atual e as 2 seguintes, descarregadas inteiras enquanto há rede (Cache Storage, servidas pelo service worker). Num túnel ou zona sem sinal a música continua e a seguinte entra na mesma. As já tocadas são apagadas para não ocupar espaço.
- O servidor mede, em segundo plano e com o servidor livre, o silêncio no início e no fim de cada música (`tracks.lead` / `tracks.tail`): cada faixa começa logo no som e a seguinte entra quando o som acaba.
- Crossfade (computador/Android): a faixa seguinte é preparada uns segundos antes e a mistura usa uma curva suave de potência constante, em passos de 20 ms. No iPhone o browser não deixa controlar o volume; aí a transição é sem pausas (sem silêncio e com a seguinte já carregada).
