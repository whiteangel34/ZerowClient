package net.zerow.client.net;

import it.unimi.dsi.fastutil.booleans.BooleanConsumer;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.screen.ConfirmScreen;
import net.minecraft.client.gui.tooltip.Tooltip;
import net.minecraft.client.gui.widget.ButtonWidget;
import net.minecraft.client.gui.widget.DirectionalLayoutWidget;
import net.minecraft.client.toast.SystemToast;
import net.minecraft.text.Text;
import net.minecraft.util.Formatting;
import net.zerow.client.ZerowConfig;

import java.net.URI;
import java.util.Locale;
import java.util.Set;

/**
 * IP guard: the ways a server or a player can learn your IP without you joining their server.
 *  - a server resource pack hosted on some other website (that site sees your IP when it downloads)
 *  - a server transfer to a different server
 *  - chat links to IP loggers, or link shorteners that hide where they lead
 * Each one asks first, names the site, and remembers a "yes" per server.
 */
public final class IpGuard {
    private IpGuard() {
    }

    /** Known IP logger services (and their many disguise domains). */
    private static final Set<String> LOGGERS = Set.of(
            "grabify.link", "grabify.org", "grabify.icu", "iplogger.org", "iplogger.com", "iplogger.ru", "iplogger.info", "iplogger.co",
            "iplogger.cn", "2no.co", "yip.su", "iplis.ru", "02ip.ru", "ezstat.ru", "blasze.com", "blasze.tk", "ipgrabber.ru", "ipgraber.ru",
            "lovebird.guru", "trulove.guru", "dateing.club", "otherhalf.life", "shrekis.life", "datasig.io", "datauth.io", "headshot.monster",
            "gaming-at-my.best", "progaming.monster", "yourmy.monster", "screenshare.host", "imageshare.best", "screenshot.best",
            "gamingfun.me", "catsnthing.com", "catsnthings.fun", "curiouscat.club", "joinmy.site", "fortnitechat.site", "fortnight.space",
            "freegiftcards.co", "stopify.co", "leancoding.co", "bmwforum.co", "quickmessage.us", "spottyfly.com", "canarytokens.com",
            "canarytokens.org", "ps3cfw.com", "xn--yutube-iqc.com", "xn--discrd-zxa.com", "xn--minecrft-5ya.com", "iplogger.de",
            "ipgrab.net", "grabify.world", "linkify.me", "webresolver.nl", "whatstheirip.com", "ip-tracker.org");

    /** Link shorteners: the real destination is hidden until you open it. */
    private static final Set<String> SHORTENERS = Set.of(
            "bit.ly", "tinyurl.com", "t.co", "is.gd", "v.gd", "cutt.ly", "rb.gy", "shorturl.at", "ow.ly", "buff.ly", "tiny.cc", "t.ly",
            "s.id", "rebrand.ly", "bl.ink", "goo.su", "clck.ru", "u.to", "shorturl.asia", "short.gy", "lnkd.in");

    /** Mojang's own hosts: packs from here are fine (Realms and many servers use mc-packs.net). */
    private static final Set<String> MOJANG = Set.of("mc-packs.net", "minecraft.net", "mojang.com", "minecraftservices.com");

    /** Second-level public suffixes, so "server.co.uk" compares as one site. */
    private static final Set<String> TWO_LEVEL = Set.of("co.uk", "org.uk", "ac.uk", "co.at", "or.at", "gv.at", "ac.at", "com.au", "net.au",
            "org.au", "co.nz", "com.br", "com.tr", "co.jp", "co.kr", "com.cn", "com.mx", "com.ar", "co.za", "com.pl", "co.in", "com.ru");

    public static boolean packsOn() { return ZerowConfig.INSTANCE.guardPacks; }
    public static boolean transfersOn() { return ZerowConfig.INSTANCE.guardTransfers; }
    public static boolean linksOn() { return ZerowConfig.INSTANCE.guardLinks; }

    public static String host(String url) {
        try {
            String h = URI.create(url.trim()).getHost();
            return h == null ? "" : h.toLowerCase(Locale.ROOT);
        } catch (RuntimeException e) {
            return "";
        }
    }

    /** "play.example.com:25565" -> "play.example.com". */
    public static String serverHost(String address) {
        if (address == null) return "";
        String a = address.trim().toLowerCase(Locale.ROOT);
        if (a.startsWith("[")) return a.substring(1, Math.max(1, a.indexOf(']')));
        int c = a.lastIndexOf(':');
        return c > 0 && a.indexOf(':') == c ? a.substring(0, c) : a;
    }

    /** The site a host belongs to ("cdn.play.example.com" -> "example.com"); IP addresses stay as they are. */
    public static String site(String host) {
        if (host == null || host.isEmpty()) return "";
        if (host.contains(":") || host.matches("\\d{1,3}(\\.\\d{1,3}){3}")) return host;
        String[] p = host.split("\\.");
        if (p.length <= 2) return host;
        String two = p[p.length - 2] + "." + p[p.length - 1];
        if (TWO_LEVEL.contains(two) && p.length >= 3) return p[p.length - 3] + "." + two;
        return two;
    }

    public static boolean sameSite(String a, String b) {
        return !a.isEmpty() && site(a).equals(site(b));
    }

    /** null, or what makes this link dangerous. */
    public static String linkWarning(String url) {
        String h = host(url);
        if (h.isEmpty()) return null;
        String s = site(h);
        if (LOGGERS.contains(h) || LOGGERS.contains(s)) return "Warning: " + h + " is an IP logger. Opening it shows your IP address to whoever sent it.";
        if (SHORTENERS.contains(h) || SHORTENERS.contains(s)) return "Careful: " + h + " is a link shortener - it hides where the link really goes (often IP loggers).";
        if (h.startsWith("xn--") || h.contains(".xn--")) return "Careful: " + h + " uses look-alike letters and may imitate another website.";
        return null;
    }

    /** Must the player be asked before this pack download? */
    public static boolean packNeedsConsent(String server, String packHost) {
        if (!packsOn() || packHost.isEmpty()) return false;
        if (LOGGERS.contains(packHost) || LOGGERS.contains(site(packHost))) return true;     // always, even if trusted before
        if (sameSite(server, packHost) || MOJANG.contains(site(packHost))) return false;
        return !trusted("pack", server, packHost);
    }

    public static boolean transferNeedsConsent(String server, String target) {
        if (!transfersOn() || target.isEmpty()) return false;
        return !sameSite(server, target) && !trusted("move", server, target);
    }

    /** kind is "pack" or "move": allowing packs from a site never allows being moved there, and the other way round. */
    public static boolean trusted(String kind, String server, String other) {
        return ZerowConfig.INSTANCE.trustedHosts.contains(kind + ":" + site(server) + ">" + site(other));
    }

    public static void trust(String kind, String server, String other) {
        String k = kind + ":" + site(server) + ">" + site(other);
        if (!ZerowConfig.INSTANCE.trustedHosts.contains(k)) {
            ZerowConfig.INSTANCE.trustedHosts.add(k);
            ZerowConfig.INSTANCE.save();
        }
    }

    public static ConfirmScreen packScreen(String server, String packHost, boolean required, BooleanConsumer answer) {
        boolean logger = LOGGERS.contains(packHost) || LOGGERS.contains(site(packHost));
        Text msg = Text.literal(server + " wants your game to download a resource pack from " + packHost + ". ")
                .append(Text.literal(logger ? "That site is a known IP logger: it would get your IP address."
                        : "That website will see your IP address when the pack downloads.").formatted(logger ? Formatting.RED : Formatting.GOLD))
                .append(Text.literal(required ? "\nThe server requires this pack: saying no leaves the server." : ""));
        return new GuardScreen(answer, Text.literal("Download a pack from another website?"), msg,
                Text.literal(logger ? "Download anyway" : "Download"), Text.literal("Don't download"),
                () -> ZerowConfig.INSTANCE.guardPacks = false, "pack questions");
    }

    public static ConfirmScreen transferScreen(String server, String target, BooleanConsumer answer) {
        Text msg = Text.literal(server + " wants to move you to another server: " + target + ". ")
                .append(Text.literal("That server will see your IP address.").formatted(Formatting.GOLD));
        return new GuardScreen(answer, Text.literal("Move to another server?"), msg, Text.literal("Go there"), Text.literal("Stay off it"),
                () -> ZerowConfig.INSTANCE.guardTransfers = false, "server move questions");
    }

    /** Minecraft's yes/no screen with a third button that says yes and stops these questions. */
    private static final class GuardScreen extends ConfirmScreen {
        private final Runnable turnOff;
        private final String what;

        GuardScreen(BooleanConsumer answer, Text title, Text message, Text yes, Text no, Runnable turnOff, String what) {
            super(answer, title, message, yes, no);
            this.turnOff = turnOff;
            this.what = what;
        }

        @Override
        protected void addButtons(DirectionalLayoutWidget row) {
            int w = Math.max(80, Math.min(120, (this.width - 40) / 3 - 8));
            this.yesButton = row.add(ButtonWidget.builder(this.yesText, b -> this.callback.accept(true)).width(w).build());
            this.noButton = row.add(ButtonWidget.builder(this.noText, b -> this.callback.accept(false)).width(w).build());
            row.add(ButtonWidget.builder(Text.literal("Don't ask again"), b -> {
                        turnOff.run();
                        ZerowConfig.INSTANCE.save();
                        SystemToast.show(MinecraftClient.getInstance().getToastManager(), SystemToast.Type.PERIODIC_NOTIFICATION,
                                Text.literal("Turned off " + what), Text.literal("Turn them back on: pause menu > Zerow > Privacy"));
                        this.callback.accept(true);
                    }).width(w)
                    .tooltip(Tooltip.of(Text.literal("Says yes now and stops asking. You can turn this back on in the Zerow settings under Privacy.")))
                    .build());
        }
    }
}
