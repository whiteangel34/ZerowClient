<p align="center"><img src="brand/logo-white.png" width="180" alt="ZerowClient logo"></p>

# ZerowClient

A performance-first Minecraft: Java Edition launcher with its own in-game client, in a black-and-white suit-display style.

You can contact me under: leonbottinger3@gmail.com

```
launcher/        Electron app (Windows): versions, Java, accounts, launching, FPS tuning, content, AI Doctor, friends
mod/             The in-game part (Fabric, Minecraft 1.21.11): title screen, pause menu, effects, friends
friends-server/  Optional self-hosted connection broker for the friends system
```

## Sign-in and privacy

ZerowClient signs players in with their own Microsoft account using Microsoft's **device-code flow**: the launcher shows a short code, the player enters it on Microsoft's own website (microsoft.com/link), and Microsoft returns a token to the launcher. ZerowClient never sees or stores the player's password.

The token is used only for what launching Minecraft needs:

1. Xbox Live and XSTS sign-in for that account
2. `api.minecraftservices.com`: the Minecraft profile (name, UUID, skin) and the check that the account owns Minecraft: Java Edition
3. Passing the Minecraft access token to the game, as the official launcher does

### What is stored, and how

- **Encrypted with your Windows login** (DPAPI through Electron `safeStorage`): accounts and login tokens, friends, friend requests, chat history and per-friend keys, the AI key. Other Windows users, other PCs and copied files cannot read them. On Windows these are never written as plain text: if encryption is not available, they stay in memory for that session only. Older plain files are encrypted on the next start, and the plain copy is overwritten.
- **Not stored at all:** your password (Microsoft never gives it to the launcher), friends' skins (memory only), chat lines in launcher logs.
- **Cleaned up:** launcher logs after 14 days, Minecraft log archives after 30 days, crash reports after 90 days (Settings → Privacy, with buttons to delete all logs or the chat history now). Tokens are masked in every log.

### Friends without giving away your IP

- A friend request is a small note signed through Mojang and passed on by the broker. **No direct connection** is made until the request is accepted, so strangers never learn your IP address.
- Only friends and people you sent a request to are ever answered. Each connection offer must be signed with a key you and that friend share (or proven through Mojang before you have one); anyone else is ignored before any connection starts, even if they claim a friend's broker id.
- Broker ids are a one-way hash of the UUID, so the broker (a third party by default, or your own friends-server) does not see which Minecraft accounts are online or who talks to whom.
- Options in the Friends tab: turn off friend requests from people you haven't added, and hide which world or server you are in.
- Once connected, friends talk over WebRTC's encrypted data channels, and both sides prove their identity again with Mojang's session check (`join` / `hasJoined`, the same one Minecraft servers use).

### Private connection (hide your IP from servers)

Settings → Private connection sends the game's server connections through a SOCKS5 proxy (most VPN providers offer one, or use your own), so servers only see the proxy's address:

- Covers joining servers, the server list ping (including Minecraft's legacy ping fallback) and Minecraft's own downloads such as server resource packs.
- **Kill switch:** if the proxy is down or refuses the login, the game does not connect at all - it never falls back to a direct connection. Versions without ZerowClient's mod (anything but 1.21.11 Fabric) are not started while it is on, because they could not route their connections.
- The proxy password is encrypted with your Windows login and handed to the game in its environment, never on the command line (which Minecraft copies into crash reports). Java is stopped from sending your Windows user name to the proxy.
- "Test" logs in to the proxy and shows the address servers will see.
- Single player, LAN worlds and friends' worlds through ZerowClient stay direct; friends you play with can still see your IP.

### IP guard (on by default, no proxy needed)

Without a proxy, a server can still pass your IP to other people. The IP guard closes the common ways this happens. Each part has its own switch (Settings → Privacy in the launcher, or the Zerow tab in the pause menu):

- **Ask before packs from other websites:** if a server wants you to download a pack hosted somewhere other than the server's own site (or Mojang's pack host), ZerowClient asks first. Nothing is downloaded until you agree. If you say no to a required pack, you leave the server.
- **Ask before moving to another server:** if a server tries to move you to a server on another site, you are asked before your game connects there.
- **Warn about IP-logger links:** Minecraft's "open this link?" screen gets a red warning for known IP loggers (such as Grabify or IPLogger), link shorteners that hide where a link goes, and look-alike addresses.
- Each pop-up has a **Don't ask again** button. It says yes this time and switches that pop-up off.
- Your answers are remembered per server, and allowing packs from a site never also allows being moved there. "Forget approved sites" in the pause menu clears them.

### Other

- Minecraft's options are set to leave your name out of servers' online-player previews and to turn off optional telemetry.
- ZerowClient has no server of its own and no analytics. The optional AI Doctor sends a crash log to Anthropic only when you add your own API key and ask, with chat, tokens and your Windows user name removed.
- Limits: the Minecraft access token is passed to the game on its command line (as with every launcher). Without Private connection, servers you join see your IP as usual (the IP guard only stops it from spreading further).

## Launcher
- **Every Minecraft version** from Mojang's manifest, down to rd-132211, with the right Java runtime chosen automatically (Java 8, 17, 21, 25).
- **Fabric profiles**, each in its own game folder.
- **Render engines:** OpenGL (Sodium, plus Iris for shaders) or Vulkan (VulkanMod), with Lithium, FerriteCore, BadOptimizations, Krypton and Moonrise (plus ImmediatelyFast and MoreCulling on OpenGL). *Auto* measures both on your PC and keeps the faster one.
- **FPS tuning from outside the game:** dedicated GPU routing, tuned JVM flags, automatic RAM sizing, CPU priority, optional High-performance power plan while playing.
- **GPU focus:** while you play, the game gets high GPU scheduling priority, Windows power throttling is turned off for it, its render thread runs as a Windows "Games" thread, and the launcher steps back. Only the game process is touched.
- **Engine tuning on fast PCs:** at a measured 240+ FPS, VulkanMod/Sodium may prepare one more frame ahead (back to default below 120 FPS or with shaders; your own changes are kept).
- **Fastest server route:** servers with several addresses are probed and the quickest one is used.
- **Installer:** a dark one-user installer (no admin rights) with update detection, English and German.
- **Content:** drag & drop mods, resource packs and shader packs. Packs and shaders reload live; mods are staged and the game relaunches into the same world or server.
- **AI Doctor:** an offline rule engine for crashes and FPS drops, plus optional Claude analysis with your own API key.
- **Now playing** from Windows media controls (Spotify, SoundCloud, YouTube, Apple Music and any other player), following whichever one is actually playing, shown on the in-game title screen with where it plays from.

## In-game (1.21.11)
- **Title screen:** animated GPU background, album-cover music card, digital clock, holographic profile head, friends button.
- **Pause menu:** a large holographic 3D head in the middle, tabs for Game, FPS & Graphics, Resource Packs, Shaders, Mods, Friends and Zerow settings.
- **Smoothness:** even frame pacing when FPS is capped, menus at your monitor's refresh rate, smooth scrolling, GUI scale slider like vanilla.
- **Every menu skinned:** vanilla options, world lists, sliders, text fields and tooltips use the Zerow look.
- **Effects:** frosted-glass panels over a dual-Kawase blur, a smoother menu blur with a focus pull, bloom on ZerowClient screens, holographic heads. Effects run only while a menu is open, never during gameplay, and can each be turned off.
- **Friends:** add people by username (they accept or deny), chat, invites, and joining a friend's singleplayer world, connected peer to peer.
- The mod is loaded with `-Dfabric.addMods` from the launcher's folder, so it never appears in `mods/`. It needs no Fabric API.

## Building

- **Mod:** `cd mod && ./gradlew build` (Java 21), then copy `build/libs/zerow-1.0.0.jar` to `launcher/mod/`.
- **Launcher:** `cd launcher && npm install && npm run dist` builds the Windows installer.
- **Tests:** `cd launcher && npm test`.

## Limits
- Mods cannot be hot-loaded into a running Java game; ZerowClient stages them and relaunches into the same world or server.
- Shaders need the OpenGL engine (Iris needs Sodium, which VulkanMod replaces).
- Frosted glass falls back to classic panels under VulkanMod; blur, bloom and holograms still work there.
- The in-game part targets 1.21.11. Other versions get the launcher-side optimizations.

ZerowClient is not affiliated with Mojang or Microsoft.
