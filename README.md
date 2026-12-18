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

Tokens are stored only on the player's PC, encrypted with the operating system's key store (Windows DPAPI through Electron `safeStorage`), and are removed from logs. ZerowClient has no server of its own; the friends system uses a public PeerJS connection broker and public STUN servers only to set up direct connections (or a broker you host yourself). The optional AI Doctor sends a crash log to Anthropic only when the player adds their own API key and asks for it, with tokens and the Windows user name removed first.

The friends system proves who a player is with Mojang's standard session check (`join` / `hasJoined`, the same one Minecraft servers use) and connects friends directly, peer to peer.

## Launcher
- **Every Minecraft version** from Mojang's manifest, down to rd-132211, with the right Java runtime chosen automatically (Java 8, 17, 21, 25).
- **Fabric profiles**, each in its own game folder.
- **Render engines:** OpenGL (Sodium, plus Iris for shaders) or Vulkan (VulkanMod), with Lithium, FerriteCore, BadOptimizations, Krypton and Moonrise. *Auto* measures both on your PC and keeps the faster one.
- **FPS tuning from outside the game:** dedicated GPU routing, tuned JVM flags, automatic RAM sizing, CPU priority, optional High-performance power plan while playing.
- **Content:** drag & drop mods, resource packs and shader packs. Packs and shaders reload live; mods are staged and the game relaunches into the same world or server.
- **AI Doctor:** an offline rule engine for crashes and FPS drops, plus optional Claude analysis with your own API key.
- **Now playing** from Windows media controls, shown on the in-game title screen.

## In-game (1.21.11)
- **Title screen:** animated GPU background, album-cover music card, digital clock, holographic profile head, friends button.
- **Pause menu:** a large holographic 3D head in the middle, tabs for Game, FPS & Graphics, Resource Packs, Shaders, Mods, Friends and Zerow settings.
- **Effects:** frosted-glass panels over a dual-Kawase blur, a smoother menu blur with a focus pull, bloom on ZerowClient screens, holographic heads. Effects run only while a menu is open, never during gameplay, and can each be turned off.
- **Friends:** friend requests, chat, invites, and joining a friend's singleplayer world, connected peer to peer.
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
