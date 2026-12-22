package net.zerow.client.link;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import net.minecraft.client.MinecraftClient;
import net.zerow.client.ZerowConfig;
import net.zerow.client.ZerowMod;
import net.zerow.client.ui.Textures;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;

/** Connection to the ZerowClient launcher (127.0.0.1, token from the launch arguments). */
public final class Bridge {
    private Bridge() {}

    private static volatile Socket socket;
    private static volatile OutputStream out;
    public static volatile int stagedMods;
    private static int port;
    private static String token;

    public static boolean connected() { return out != null; }

    public static void start() {
        String spec = System.getProperty("zerow.bridge", "");
        int i = spec.indexOf(':');
        if (i <= 0) return; // started without the launcher: everything else still works
        try {
            port = Integer.parseInt(spec.substring(0, i));
            token = spec.substring(i + 1);
        } catch (NumberFormatException e) {
            return;
        }
        Thread t = new Thread(Bridge::loop, "Zerow Bridge");
        t.setDaemon(true);
        t.start();
    }

    private static void loop() {
        for (int attempt = 0; attempt < 30; attempt++) {
            try (Socket s = new Socket(InetAddress.getLoopbackAddress(), port)) {
                s.setTcpNoDelay(true);
                socket = s;
                out = s.getOutputStream();
                JsonObject hello = new JsonObject();
                hello.addProperty("type", "hello");
                hello.addProperty("token", token);
                hello.addProperty("mod", ZerowMod.VERSION);
                send(hello);
                attempt = 0;
                BufferedReader in = new BufferedReader(new InputStreamReader(s.getInputStream(), StandardCharsets.UTF_8));
                String line;
                while ((line = in.readLine()) != null) {
                    try {
                        JsonObject msg = JsonParser.parseString(line).getAsJsonObject();
                        MinecraftClient.getInstance().execute(() -> handle(msg));
                    } catch (Exception e) {
                        ZerowMod.LOG.debug("Bad bridge message: {}", e.toString());
                    }
                }
            } catch (Exception e) {
                ZerowMod.LOG.debug("Bridge: {}", e.toString());
            } finally {
                out = null;
                socket = null;
            }
            try { Thread.sleep(2000); } catch (InterruptedException e) { return; }
        }
    }

    public static synchronized void send(JsonObject msg) {
        OutputStream o = out;
        if (o == null) return;
        try {
            o.write((msg.toString() + "\n").getBytes(StandardCharsets.UTF_8));
            o.flush();
        } catch (Exception e) {
            out = null;
        }
    }

    public static void send(String type) {
        JsonObject m = new JsonObject();
        m.addProperty("type", type);
        send(m);
    }

    /** Runs on the render thread. */
    private static void handle(JsonObject m) {
        try {
            dispatch(m);
        } catch (RuntimeException e) {
            // a malformed message must never reach Minecraft's render loop
            ZerowMod.LOG.warn("Ignored bridge message {}: {}", m.has("type") ? m.get("type") : "?", e.toString());
        }
    }

    private static void dispatch(JsonObject m) {
        String type = m.has("type") ? m.get("type").getAsString() : "";
        switch (type) {
            case "proxy" -> net.zerow.client.net.PrivateConnection.setCredentials(
                    m.has("user") ? m.get("user").getAsString() : "", m.has("pass") ? m.get("pass").getAsString() : "");
            case "config" -> ZerowConfig.INSTANCE.apply(m.getAsJsonObject("settings"));
            case "media" -> {
                Media.update(str(m, "title"), str(m, "artist"), str(m, "source"), m.has("playing") && m.get("playing").getAsBoolean(),
                        m.has("posMs") ? m.get("posMs").getAsLong() : 0, m.has("durMs") ? m.get("durMs").getAsLong() : 0);
                if (m.has("cover")) Textures.setCover(m.get("cover").getAsString());
            }
            case "reloadPacks" -> Packs.reload(str(m, "enable"));
            case "reloadShaders" -> Shaders.apply(str(m, "pack"));
            case "modsStaged" -> stagedMods = m.get("count").getAsInt();
            case "relaunch" -> ZerowMod.quitForRelaunch(false);
            case "social" -> Friends.apply(m);
            case "socialChat" -> Friends.applyChat(m);
            case "socialNotify" -> Friends.notice(m);
            case "socialSkin" -> Friends.skin(m);
            case "openToFriends" -> Friends.openToFriends();
            case "joinedVia" -> Friends.joinedVia(str(m, "address"), str(m, "name"));
            case "connect" -> Friends.connect(str(m, "host"), m.get("port").getAsInt(), str(m, "name"), str(m, "world"));
            default -> { }
        }
    }

    private static String str(JsonObject m, String k) {
        return m.has(k) && !m.get(k).isJsonNull() ? m.get(k).getAsString() : null;
    }
}
