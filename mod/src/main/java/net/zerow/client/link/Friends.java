package net.zerow.client.link;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.screen.TitleScreen;
import net.minecraft.client.gui.screen.multiplayer.ConnectScreen;
import net.minecraft.client.network.ServerAddress;
import net.minecraft.client.network.ServerInfo;
import net.minecraft.server.integrated.IntegratedServer;
import net.minecraft.text.Text;
import net.minecraft.util.NetworkUtils;
import net.zerow.client.ZerowMod;
import net.zerow.client.ui.FriendToast;
import net.zerow.client.ui.Textures;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/**
 * Friends, in game. The launcher owns the friends network (verified identities, direct
 * encrypted connections); this mirrors its state for the in-game UI, reports what the
 * player is doing, opens the world to friends and joins a friend's world through the
 * launcher's local tunnel.
 */
public final class Friends {
    private Friends() {}

    public record Status(String where, String world, String version, String server, String host, boolean joinable) {
        public String describe(boolean online) {
            if (!online) return "Offline";
            String v = version == null || version.isEmpty() ? "" : " · " + version;
            return switch (where == null ? "" : where) {
                case "hosting" -> "Hosting \"" + nz(world, "a world") + "\"" + v;
                case "singleplayer" -> "Playing \"" + nz(world, "a world") + "\"" + v;
                case "server" -> "On " + nz(server, "a server") + v;
                case "friend" -> "In " + nz(host, "a friend") + "'s world" + v;
                case "menu" -> "In the menu" + v;
                default -> "In the launcher";
            };
        }
    }

    public record Friend(String uuid, String name, boolean online, Status status, int unread, String inviteWorld, String lastText, boolean lastMine) {}
    public record Req(String uuid, String name) {}
    public record Msg(String id, String from, String text, long at, boolean delivered) {}

    public static volatile boolean enabled, ready;
    public static volatile String reason = "", meName = "", meUuid = "";
    public static volatile List<Friend> friends = List.of();
    public static volatile List<Req> incoming = List.of(), outgoing = List.of(), joinRequests = List.of();
    public static volatile boolean hostingOpen, openToFriends;
    public static volatile int hostingPort, online;
    /** Bumped on every change; screens rebuild when it moves. */
    public static volatile int version;
    private static final Map<String, List<Msg>> CHATS = new HashMap<>();
    /** Set while connected to a friend's world through the tunnel. */
    private static String joinedHost, joinedAddress;
    private static String lastPresence = "";
    private static int tickCount;

    // ---------------------------------------------------------------- from the launcher
    public static void apply(JsonObject m) {
        enabled = bool(m, "enabled");
        reason = str(m, "reason");
        if (!enabled) { friends = List.of(); version++; return; }
        ready = bool(m, "ready");
        JsonObject me = m.has("me") && m.get("me").isJsonObject() ? m.getAsJsonObject("me") : null;
        if (me != null) { meName = str(me, "name"); meUuid = str(me, "uuid"); }
        online = m.has("online") ? m.get("online").getAsInt() : 0;
        List<Friend> fl = new ArrayList<>();
        for (JsonElement e : arr(m, "friends")) {
            JsonObject f = e.getAsJsonObject();
            Status st = null;
            if (f.has("status") && f.get("status").isJsonObject()) {
                JsonObject s = f.getAsJsonObject("status");
                st = new Status(str(s, "where"), str(s, "world"), str(s, "version"), str(s, "server"), str(s, "host"), bool(s, "joinable"));
            }
            JsonObject inv = f.has("invite") && f.get("invite").isJsonObject() ? f.getAsJsonObject("invite") : null;
            JsonObject last = f.has("last") && f.get("last").isJsonObject() ? f.getAsJsonObject("last") : null;
            fl.add(new Friend(str(f, "uuid"), str(f, "name"), bool(f, "online"), st, f.has("unread") ? f.get("unread").getAsInt() : 0,
                    inv != null ? str(inv, "world") : null, last != null ? str(last, "text") : null, last != null && bool(last, "mine")));
        }
        friends = List.copyOf(fl);
        incoming = reqs(m, "incoming");
        outgoing = reqs(m, "outgoing");
        joinRequests = reqs(m, "joinRequests");
        openToFriends = bool(m, "openToFriends");
        JsonObject h = m.has("hosting") && m.get("hosting").isJsonObject() ? m.getAsJsonObject("hosting") : null;
        hostingOpen = h != null && bool(h, "open");
        hostingPort = h != null && h.has("port") ? h.get("port").getAsInt() : 0;
        version++;
    }

    public static void applyChat(JsonObject m) {
        String uuid = str(m, "uuid");
        List<Msg> list = new ArrayList<>();
        for (JsonElement e : arr(m, "messages")) {
            JsonObject x = e.getAsJsonObject();
            list.add(new Msg(str(x, "id"), str(x, "from"), str(x, "text"), x.has("at") ? x.get("at").getAsLong() : 0, bool(x, "delivered")));
        }
        synchronized (CHATS) { CHATS.put(uuid, list); }
        version++;
    }

    public static void notice(JsonObject m) {
        String kind = str(m, "kind"), text = str(m, "text");
        if (text.isEmpty() || bool(m, "quiet") && "info".equals(kind)) {
            if (!text.isEmpty()) FriendToast.show("info", str(m, "uuid"), "", text);
            return;
        }
        if ("online".equals(kind)) return;            // shown in the list; no pop-up spam
        String title = switch (kind) {
            case "invite" -> "INVITE";
            case "msg" -> str(m, "name");
            case "request" -> "FRIEND REQUEST";
            case "join-request" -> "JOIN REQUEST";
            case "friend" -> "NEW FRIEND";
            case "error" -> "FRIENDS";
            default -> "FRIENDS";
        };
        String hint = switch (kind) {
            case "invite" -> inWorld() ? "Pause → Friends to join" : "Open Friends to join";
            case "join-request" -> "Pause → Friends to allow";
            case "request" -> "Press Esc to accept or deny";
            default -> "";
        };
        FriendToast.show(kind, str(m, "uuid"), title, hint.isEmpty() ? text : text + "\n" + hint);
    }

    public static void skin(JsonObject m) { Textures.setFriendSkin(str(m, "uuid"), str(m, "png")); }

    public static List<Msg> chat(String uuid) {
        synchronized (CHATS) { return List.copyOf(CHATS.getOrDefault(uuid, List.of())); }
    }

    // ---------------------------------------------------------------- to the launcher
    public static void action(String action, String uuid) { action(action, uuid, null); }

    public static void action(String action, String uuid, String text) {
        JsonObject m = new JsonObject();
        m.addProperty("type", "socialAction");
        m.addProperty("action", action);
        if (uuid != null) m.addProperty("uuid", uuid);
        if (text != null) { m.addProperty("text", text); m.addProperty("name", text); }
        Bridge.send(m);
    }

    public static void setOpen(boolean on) {
        JsonObject m = new JsonObject();
        m.addProperty("type", "socialAction");
        m.addProperty("action", "open");
        m.addProperty("on", on);
        Bridge.send(m);
    }

    public static void answer(String uuid, boolean allow) {
        JsonObject m = new JsonObject();
        m.addProperty("type", "socialAction");
        m.addProperty("action", "answer");
        m.addProperty("uuid", uuid);
        m.addProperty("allow", allow);
        Bridge.send(m);
    }

    public static int badge() {
        int n = incoming.size() + joinRequests.size();
        for (Friend f : friends) n += f.unread() + (f.inviteWorld() != null ? 1 : 0);
        return n;
    }

    // ---------------------------------------------------------------- hosting and joining
    /** The launcher asks: open this singleplayer world to friends (LAN on a local port). */
    public static void openToFriends() {
        MinecraftClient mc = MinecraftClient.getInstance();
        IntegratedServer server = mc.getServer();
        int port = 0;
        if (server != null && mc.world != null) {
            if (server.isRemote()) port = server.getServerPort();
            else {
                // automated two-player tests run without Mojang's servers; never set by the app itself
                if (Boolean.getBoolean("zerow.socialTest")) server.setOnlineMode(false);
                int p = NetworkUtils.findLocalPort();
                if (server.openToLan(server.getDefaultGameMode(), false, p)) {
                    port = p;
                    if (mc.player != null) mc.player.sendMessage(Text.literal("§7[§fZerow§7] Your world is open to friends. They connect directly to your game."), false);
                }
            }
        }
        JsonObject m = new JsonObject();
        m.addProperty("type", "hosting");
        m.addProperty("port", port);
        Bridge.send(m);
        sendPresence(true);
    }

    /** The launcher's tunnel to a friend's world is ready: leave the current world and connect. */
    public static void connect(String host, int port, String name, String world) {
        MinecraftClient mc = MinecraftClient.getInstance();
        String addr = host + ":" + port;
        joinedHost = name;
        joinedAddress = addr;
        if (mc.world != null) mc.disconnect(Text.literal("Joining " + name));
        ServerInfo info = new ServerInfo(name + "'s world", addr, ServerInfo.ServerType.OTHER);
        ConnectScreen.connect(new TitleScreen(), mc, ServerAddress.parse(addr), info, false, null);
        ZerowMod.LOG.info("Joining {}'s world \"{}\" through the friends tunnel", name, world);
    }

    // ---------------------------------------------------------------- presence
    public static void tick() {
        if (++tickCount % 20 == 0) sendPresence(false);
    }

    private static void sendPresence(boolean force) {
        if (!Bridge.connected()) return;
        MinecraftClient mc = MinecraftClient.getInstance();
        String where = "menu", world = "", server = "", host = "";
        IntegratedServer is = mc.getServer();
        if (mc.world != null && is != null) {
            where = is.isRemote() ? "hosting" : "singleplayer";
            world = is.getSaveProperties().getLevelName();
        } else if (mc.world != null) {
            ServerInfo e = mc.getCurrentServerEntry();
            String addr = e != null ? e.address : "";
            if (joinedAddress != null && joinedAddress.equals(addr)) { where = "friend"; host = joinedHost; }
            else { where = "server"; server = addr; }
        } else if (!(mc.currentScreen instanceof ConnectScreen)) {
            joinedHost = null; joinedAddress = null;
        }
        String key = where + "|" + world + "|" + server + "|" + host;
        if (!force && key.equals(lastPresence)) return;
        lastPresence = key;
        JsonObject m = new JsonObject();
        m.addProperty("type", "presence");
        m.addProperty("where", where);
        m.addProperty("world", world);
        m.addProperty("server", server);
        m.addProperty("host", Objects.requireNonNullElse(host, ""));
        Bridge.send(m);
    }

    /** Name of the friend whose world we are in, or null. */
    public static String joinedHost() { return joinedHost; }

    /** The launcher started the game straight into a friend's world (quick play). */
    public static void joinedVia(String address, String name) { joinedAddress = address; joinedHost = name; }

    public static boolean inWorld() { return MinecraftClient.getInstance().world != null; }

    /** In a singleplayer world (so friends can be invited)? */
    public static boolean canHost() { return MinecraftClient.getInstance().getServer() != null && MinecraftClient.getInstance().world != null; }

    public static Friend find(String uuid) {
        for (Friend f : friends) if (f.uuid().equals(uuid)) return f;
        return null;
    }

    // ---------------------------------------------------------------- json helpers
    private static List<Req> reqs(JsonObject m, String k) {
        List<Req> out = new ArrayList<>();
        for (JsonElement e : arr(m, k)) out.add(new Req(str(e.getAsJsonObject(), "uuid"), str(e.getAsJsonObject(), "name")));
        return List.copyOf(out);
    }
    private static JsonArray arr(JsonObject m, String k) { return m.has(k) && m.get(k).isJsonArray() ? m.getAsJsonArray(k) : new JsonArray(); }
    /** Text that other players control: Minecraft formatting codes (§) are removed so nothing can pose as a system message. */
    private static String str(JsonObject m, String k) {
        return m.has(k) && !m.get(k).isJsonNull() ? m.get(k).getAsString().replace("\u00a7", "") : "";
    }
    private static boolean bool(JsonObject m, String k) { return m.has(k) && !m.get(k).isJsonNull() && m.get(k).getAsBoolean(); }
    private static String nz(String s, String d) { return s == null || s.isEmpty() ? d : s; }
}
