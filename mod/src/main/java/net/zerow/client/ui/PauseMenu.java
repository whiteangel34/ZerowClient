package net.zerow.client.ui;

import com.google.gson.JsonObject;
import net.fabricmc.loader.api.FabricLoader;
import net.fabricmc.loader.api.ModContainer;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.Drawable;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.Element;
import net.minecraft.client.gui.Selectable;
import net.minecraft.client.gui.screen.GameMenuScreen;
import net.minecraft.client.gui.tooltip.Tooltip;
import net.minecraft.client.gui.widget.ClickableWidget;
import net.minecraft.client.gui.widget.TextWidget;
import net.minecraft.client.option.CloudRenderMode;
import net.minecraft.client.option.GameOptions;
import net.minecraft.particle.ParticlesMode;
import net.minecraft.resource.ResourcePackProfile;
import net.minecraft.text.Text;
import net.minecraft.util.Util;
import net.zerow.client.ZerowConfig;
import net.zerow.client.ZerowMod;
import net.zerow.client.link.Bridge;
import net.zerow.client.link.Packs;
import net.zerow.client.link.Shaders;
import net.zerow.client.mixin.ScreenAccessor;
import net.zerow.client.render.Sdf;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Zerow pause screen. Three zones, suit-display style:
 *  left   - slim rail of hexagon tabs with Zerow's own icons
 *  centre - the player's large 3D head as a hologram (click: profile), name plate, live telemetry
 *  right  - a glass panel with the active tab (game actions, FPS settings, packs, shaders, mods, Zerow)
 * Every vanilla button is kept (so every action works as in vanilla) and only re-skinned.
 */
public final class PauseMenu {
    private enum Tab {
        GAME("Game", Icons.PLAY), FPS("FPS & Graphics", Icons.GAUGE), PACKS("Resource Packs", Icons.LAYERS),
        SHADERS("Shaders", Icons.SUN), MODS("Mods", Icons.CUBE), FRIENDS("Friends", Icons.FRIENDS), ZEROW("Zerow", Icons.TUNE);
        final String title;
        final Icons icon;
        Tab(String t, Icons i) { title = t; icon = i; }
    }

    private interface Build { void at(int x, int y, int w); }
    private record Row(int h, Build build) {}
    private record Label(String text, int x, int y, int w, boolean header, int seq) {}

    private static Tab tab = Tab.GAME;
    private static int page;
    private static boolean optionsChanged;

    private final GameMenuScreen screen;
    private final ScreenAccessor access;
    private final MinecraftClient mc = MinecraftClient.getInstance();
    private final List<ClickableWidget> vanilla = new ArrayList<>();
    private final List<Element> content = new ArrayList<>();
    private final List<Label> labels = new ArrayList<>();
    private final Map<ClickableWidget, Float> hovers = new IdentityHashMap<>();
    private final Map<ClickableWidget, Boolean> vanillaVisible = new IdentityHashMap<>();
    private ClickableWidget returnButton, exitButton;
    private int pages = 1;
    // motion: when the menu opened, when the content last changed (tab / page), the cascade counter
    private long openedAt, contentAt;
    private int seq, slideDir = 1;
    private float indicatorY = Float.NaN;
    private final TitleHud.Roller clockRoll = new TitleHud.Roller(55), dateRoll = new TitleHud.Roller(15);
    private static final float STEP = 32;   // ms between cascading rows

    // layout
    private int railX, railY, railW, railH, tabStep = 27;
    private int px, py, pw, ph, cx, cy, cw, ch;
    private float headCx, headCy, headSize, ringR, plateTop, zoneW;

    public PauseMenu(GameMenuScreen screen) {
        this.screen = screen;
        this.access = (ScreenAccessor) screen;
    }

    // ------------------------------------------------------------------ layout
    public void init() {
        openedAt = Gfx.now();
        contentAt = openedAt + 160;
        int sw = screen.width, sh = screen.height;
        int tabs = Tab.values().length;

        railW = 30;
        tabStep = Math.max(22, Math.min(27, (sh - 16 - 44) / tabs));   // fits short screens
        railH = 44 + tabs * tabStep;
        railX = 8;
        railY = Math.max(8, (sh - railH) / 2);

        pw = Math.max(190, Math.min(280, Math.round(sw * 0.42f)));
        px = sw - pw - 8;
        py = 8;
        ph = sh - 16;
        cx = px + 10;
        cy = py + 30;
        cw = pw - 20;
        ch = ph - 38;

        // centre zone: everything between the rail and the panel
        float zx0 = railX + railW + 8, zx1 = px - 8;
        zoneW = zx1 - zx0;
        headCx = (zx0 + zx1) / 2f;
        ringR = Math.max(28, Math.min(zoneW / 2f - 4, sh * 0.32f));
        headSize = ringR * 0.95f;          // a really large head: it fills the rings and pops out past the inner ones
        headCy = Math.max(ringR + 22, sh * 0.42f);
        plateTop = headCy + ringR + 8;

        // vanilla widgets: hide the "Game Menu" title, keep and re-skin the buttons
        for (Element e : screen.children()) {
            if (e instanceof TextWidget t) t.visible = false;
            else if (e instanceof ClickableWidget w) vanilla.add(w);
        }
        for (ClickableWidget b : vanilla) vanillaVisible.put(b, b.visible);
        vanilla.sort(Comparator.comparingInt(ClickableWidget::getY).thenComparingInt(ClickableWidget::getX));
        for (ClickableWidget b : vanilla) b.setAlpha(0f);
        if (!vanilla.isEmpty()) {
            returnButton = vanilla.get(0);
            exitButton = vanilla.get(vanilla.size() - 1);
        }

        // left rail: icon tabs
        int ty = railY + 40;
        for (Tab t : Tab.values()) {
            ZButton b = new ZButton(railX + 2, ty, railW - 4, Math.min(24, tabStep - 2), Text.literal(t.title), ZButton.Style.TAB, x -> switchTo(t))
                    .icon(t.icon).selected(() -> tab == t);
            b.setTooltip(Tooltip.of(Text.literal(t.title)));
            access.zerow$addDrawableChild(b);
            Motion.enter(b, openedAt, 90 + t.ordinal() * 45, 420, -26, 0, 0.8f);
            ty += tabStep;
        }

        // centre: the hologram head (clickable)
        HeadHologram holo = access.zerow$addDrawableChild(new HeadHologram(Math.round(headCx), Math.round(headCy), headSize, ringR, screen));
        Motion.enter(holo, openedAt, 120, 700, 0, 10, 0.55f);

        // friend requests pop up above the head with Accept / Deny
        int rx = Math.max(railX + railW + 8, Math.round(headCx - RequestPrompt.W / 2f));
        RequestPrompt prompt = access.zerow$addDrawableChild(new RequestPrompt(rx, 6));
        access.zerow$addDrawableChild(prompt.acceptButton());
        access.zerow$addDrawableChild(prompt.denyButton());
        // the card sits over the head: its buttons get first pick of clicks
        @SuppressWarnings("unchecked") java.util.List<net.minecraft.client.gui.Element> kids = (java.util.List<net.minecraft.client.gui.Element>) screen.children();
        kids.remove(prompt.acceptButton()); kids.remove(prompt.denyButton());
        kids.add(0, prompt.denyButton()); kids.add(0, prompt.acceptButton());

        buildTab();
    }

    private void switchTo(Tab t) {
        if (tab == t) return;
        slideDir = t.ordinal() > tab.ordinal() ? 1 : -1;
        contentAt = Gfx.now();
        tab = t;
        page = 0;
        buildTab();
    }

    private <T extends Element & Drawable & Selectable> T add(T e) {
        content.add(e);
        if (e instanceof ClickableWidget w) Motion.enter(w, contentAt, seq++ * STEP, 380, 18 * slideDir, 0, 1f);
        return access.zerow$addDrawableChild(e);
    }

    private Label label(String text, int x, int y, int w, boolean header) { return new Label(text, x, y, w, header, seq++); }

    /** Progress 0..1 of a cascading content item. */
    private float cascade(int n) { return Motion.p(contentAt, n * STEP, 380); }

    private void buildTab() {
        for (Element e : content) access.zerow$remove(e);
        content.clear();
        labels.clear();
        seq = 0;
        for (ClickableWidget b : vanilla) b.visible = tab == Tab.GAME && vanillaVisible.getOrDefault(b, true);
        switch (tab) {
            case GAME -> layoutVanilla();
            case FPS -> paged(fpsRows(), null);
            case PACKS -> paged(packRows(), () -> footer(Icons.RELOAD, "Reload", () -> Packs.reload(null),
                    () -> Util.getOperatingSystem().open(FabricLoader.getInstance().getGameDir().resolve("resourcepacks"))));
            case SHADERS -> {
                if (Shaders.available()) paged(shaderRows(), () -> footer(Icons.RELOAD, "Reload", () -> Shaders.apply(null),
                        () -> Util.getOperatingSystem().open(Shaders.folder())));
            }
            case MODS -> paged(modRows(), this::modsFooter);
            case ZEROW -> paged(zerowRows(), null);
            case FRIENDS -> paged(friendRows(), this::friendsFooter);
        }
    }

    // ------------------------------------------------------------------ paging
    private static final int FOOTER_H = 24, NAV_H = 20;

    /** Lays rows out top-down and splits them into pages that fit the panel. */
    private void paged(List<Row> rows, Runnable footer) {
        int avail = ch - (footer != null ? FOOTER_H : 0);
        List<List<Row>> split = split(rows, avail);
        if (split.size() > 1) split = split(rows, avail - NAV_H);
        pages = Math.max(1, split.size());
        page = Math.max(0, Math.min(page, pages - 1));
        int y = cy;
        if (!split.isEmpty()) for (Row r : split.get(page)) { r.build.at(cx, y, cw); y += r.h; }
        if (footer != null) footer.run();
        if (pages > 1) {
            int ny = cy + ch - (footer != null ? FOOTER_H : 0) - NAV_H + 2;
            ZButton prev = add(new ZButton(cx + cw - 46, ny, 22, 16, Text.empty(), ZButton.Style.GHOST, b -> { page--; slideDir = -1; contentAt = Gfx.now(); buildTab(); }).icon(Icons.PREV));
            ZButton next = add(new ZButton(cx + cw - 22, ny, 22, 16, Text.empty(), ZButton.Style.GHOST, b -> { page++; slideDir = 1; contentAt = Gfx.now(); buildTab(); }).icon(Icons.NEXT));
            prev.active = page > 0;
            next.active = page < pages - 1;
            labels.add(label("PAGE " + (page + 1) + " / " + pages, cx, ny + 5, cw, false));
        }
    }

    private static List<List<Row>> split(List<Row> rows, int avail) {
        List<List<Row>> out = new ArrayList<>();
        List<Row> cur = new ArrayList<>();
        int used = 0;
        for (int i = 0; i < rows.size(); i++) {
            Row r = rows.get(i);
            // a section header moves to the next page together with its first row
            int need = r.h + (r.h == HEADER_H && i + 1 < rows.size() ? rows.get(i + 1).h : 0);
            if (used + need > avail && !cur.isEmpty()) { out.add(cur); cur = new ArrayList<>(); used = 0; }
            cur.add(r);
            used += r.h;
        }
        if (!cur.isEmpty()) out.add(cur);
        return out;
    }

    private static final int HEADER_H = 15;

    private Row header(String text) { return new Row(HEADER_H, (x, y, w) -> labels.add(label(text, x, y + 4, w, true))); }
    private Row text(String text) { return new Row(11, (x, y, w) -> labels.add(label(text, x, y, w, false))); }
    private Row slider(String l, int min, int max, int step, int v, java.util.function.IntFunction<String> f, java.util.function.IntConsumer set) {
        return new Row(26, (x, y, w) -> add(new ZSlider(x, y, w, l, min, max, step, v, f, set)));
    }
    /** Zerow setting slider: applies while dragging, saves (and tells the launcher) once on release. */
    private Row slider(String l, int min, int max, int step, int v, java.util.function.IntFunction<String> f, java.util.function.IntConsumer set, Runnable save) {
        return new Row(26, (x, y, w) -> add(new ZSlider(x, y, w, l, min, max, step, v, f, set).commitOnRelease(x2 -> save.run())));
    }
    private Row toggle(String l, java.util.function.BooleanSupplier get, java.util.function.Consumer<Boolean> set) {
        return new Row(19, (x, y, w) -> add(new ZToggle(x, y, w, l, null, get, set)));
    }
    private Row button(String l, Icons icon, ZButton.Style st, ZButton.PressAction a) {
        return new Row(22, (x, y, w) -> add(new ZButton(x, y, w, 18, Text.literal(l), st, a).icon(icon)));
    }

    // ------------------------------------------------------------------ tabs
    /** Vanilla buttons in one column; two columns for the small ones if the panel is too short. */
    private void layoutVanilla() {
        int shown = 0;
        for (ClickableWidget b : vanilla) if (b.visible) shown++;
        ZerowMod.LOG.debug("pause menu: {} vanilla buttons ({} visible)", vanilla.size(), shown);
        int rowH = shown * 24 <= ch ? 24 : 22;
        boolean twoCols = shown * rowH > ch;
        int y = cy + 2, col = 0, half = (cw - 4) / 2;
        for (ClickableWidget b : vanilla) {
            if (!b.visible) continue;
            boolean wide = !twoCols || b.getWidth() > 150;
            if (wide) {
                if (col == 1) { y += rowH; col = 0; }
                b.setDimensionsAndPosition(cw, 20, cx, y);
                y += rowH;
            } else {
                b.setDimensionsAndPosition(half, 20, cx + col * (half + 4), y);
                if (col == 1) { y += rowH; col = 0; } else col = 1;
            }
        }
    }

    private List<Row> fpsRows() {
        GameOptions o = mc.options;
        ZerowConfig z = ZerowConfig.INSTANCE;
        List<Row> r = new ArrayList<>();
        r.add(header("VIEW"));
        int maxScale = Math.max(1, mc.getWindow().calculateScaleFactor(0, mc.forcesUnicodeFont()));
        int scale = Math.min(o.getGuiScale().getValue(), maxScale);
        r.add(new Row(26, (x, y, w) -> add(new ZSlider(x, y, w, "GUI scale", 0, maxScale, 1, scale,
                v -> v == 0 ? "Auto" : v + "×", v -> {})
                .commitOnRelease(v -> { o.getGuiScale().setValue(v); optionsChanged = true; mc.onResolutionChanged(); }))));
        r.add(slider("Render distance", 2, 32, 1, o.getViewDistance().getValue(), v -> v + " ch", v -> { o.getViewDistance().setValue(v); optionsChanged = true; }));
        r.add(slider("Simulation", 5, 32, 1, o.getSimulationDistance().getValue(), v -> v + " ch", v -> { o.getSimulationDistance().setValue(v); optionsChanged = true; }));
        r.add(slider("Max FPS", 10, 260, 10, o.getMaxFps().getValue(), v -> v >= 260 ? "∞" : String.valueOf(v), v -> { o.getMaxFps().setValue(v); optionsChanged = true; }));
        r.add(slider("Field of view", 30, 110, 1, o.getFov().getValue(), v -> v + "°", v -> { o.getFov().setValue(v); optionsChanged = true; }));
        r.add(toggle("VSync", () -> o.getEnableVsync().getValue(), v -> { o.getEnableVsync().setValue(v); optionsChanged = true; }));
        r.add(header("GRAPHICS"));
        r.add(toggle("Entity shadows", () -> o.getEntityShadows().getValue(), v -> { o.getEntityShadows().setValue(v); optionsChanged = true; }));
        r.add(toggle("Smooth lighting", () -> o.getAo().getValue(), v -> { o.getAo().setValue(v); optionsChanged = true; }));
        r.add(new Row(22, (x, y, w) -> add(new ZButton(x, y, w, 18, Text.literal("Clouds: " + clouds(o.getCloudRenderModeValue())), ZButton.Style.GHOST, b -> {
            CloudRenderMode next = switch (o.getCloudRenderModeValue()) { case OFF -> CloudRenderMode.FAST; case FAST -> CloudRenderMode.FANCY; default -> CloudRenderMode.OFF; };
            o.getCloudRenderMode().setValue(next);
            b.setMessage(Text.literal("Clouds: " + clouds(next)));
            optionsChanged = true;
        }))));
        r.add(new Row(22, (x, y, w) -> add(new ZButton(x, y, w, 18, Text.literal("Particles: " + particles(o.getParticles().getValue())), ZButton.Style.GHOST, b -> {
            ParticlesMode next = switch (o.getParticles().getValue()) { case ALL -> ParticlesMode.DECREASED; case DECREASED -> ParticlesMode.MINIMAL; default -> ParticlesMode.ALL; };
            o.getParticles().setValue(next);
            b.setMessage(Text.literal("Particles: " + particles(next)));
            optionsChanged = true;
        }))));
        r.add(header("ZEROW ENGINE"));
        r.add(toggle("Occlusion culling", () -> z.occlusionCulling, v -> { z.occlusionCulling = v; z.save(); }));
        r.add(toggle("Fastest server route", () -> z.fastRoute, v -> { z.fastRoute = v; z.save(); }));
        r.add(slider("Entity distance", 16, 128, 8, z.entityDistance, v -> v + " m", v -> { z.entityDistance = v; }, z::save));
        r.add(slider("Chests & signs", 16, 128, 8, z.blockEntityDistance, v -> v + " m", v -> { z.blockEntityDistance = v; }, z::save));
        r.add(slider("Particle limit", 500, 10000, 500, z.particleLimit, String::valueOf, v -> { z.particleLimit = v; }, z::save));
        r.add(header("SMOOTHNESS"));
        r.add(toggle("Precise frame pacing", () -> z.framePacing, v -> { z.framePacing = v; z.save(); }));
        r.add(toggle("Menus at refresh rate", () -> z.smoothMenus, v -> { z.smoothMenus = v; z.save(); }));
        r.add(toggle("Smooth scrolling", () -> z.smoothScroll, v -> { z.smoothScroll = v; z.save(); }));
        return r;
    }

    private List<Row> packRows() {
        List<Row> r = new ArrayList<>();
        List<String> enabled = new ArrayList<>(Packs.manager().getEnabledIds());
        for (ResourcePackProfile p : Packs.selectable()) {
            String id = p.getId();
            r.add(toggle(p.getDisplayName().getString(), () -> enabled.contains(id), v -> {
                if (v) enabled.add(id); else enabled.remove(id);
                Packs.setEnabled(id, v);
            }));
        }
        if (r.isEmpty()) r.add(text("No resource packs yet. Drop some into ZerowClient."));
        return r;
    }

    private List<Row> shaderRows() {
        List<Row> r = new ArrayList<>();
        List<String> packs = new ArrayList<>();
        packs.add("");
        packs.addAll(Shaders.packs());
        for (String n : packs) {
            r.add(new Row(20, (x, y, w) -> add(new ZButton(x, y, w, 17, Text.literal(n.isEmpty() ? "Off (no shaders)" : n), ZButton.Style.ROW, b -> Shaders.apply(n))
                    .selected(() -> { String cur = Shaders.current(); return n.isEmpty() ? cur == null : n.equals(cur); }))));
        }
        return r;
    }

    private List<Row> modRows() {
        List<String> names = new ArrayList<>();
        for (ModContainer m : FabricLoader.getInstance().getAllMods()) {
            String id = m.getMetadata().getId();
            if (id.equals("zerow") || id.equals("minecraft") || id.equals("java") || id.equals("fabricloader") || id.equals("mixinextras")
                    || m.getContainingMod().isPresent()) continue;
            names.add(m.getMetadata().getName() + "  " + m.getMetadata().getVersion().getFriendlyString());
        }
        names.sort(String.CASE_INSENSITIVE_ORDER);
        List<Row> r = new ArrayList<>();
        r.add(header(names.size() + " MODS LOADED"));
        for (String n : names) r.add(text(n));
        if (Bridge.stagedMods > 0) {
            r.add(header(Bridge.stagedMods + " NEW MOD(S) READY"));
            r.add(text("Mods can't load into a running game:"));
            r.add(text("Zerow restarts it and rejoins for you."));
        } else if (!Bridge.connected()) {
            r.add(text("Start the game from ZerowClient to add mods live."));
        }
        return r;
    }

    private void modsFooter() {
        int by = cy + ch - FOOTER_H + 4;
        if (Bridge.stagedMods > 0) {
            add(new ZButton(cx, by, cw, 20, Text.literal("Quick relaunch & rejoin"), ZButton.Style.GOLD, b -> ZerowMod.quitForRelaunch(true)).icon(Icons.RELOAD));
        } else if (Bridge.connected()) {
            add(new ZButton(cx, by, cw, 20, Text.literal("Manage mods in ZerowClient"), ZButton.Style.GHOST, b -> openLauncher("content")).icon(Icons.CUBE));
        }
    }

    private boolean zerowDirty;

    private List<Row> zerowRows() {
        ZerowConfig z = ZerowConfig.INSTANCE;
        List<Row> r = new ArrayList<>();
        r.add(header("TITLE SCREEN"));
        r.add(toggle("Music card", () -> z.musicWidget, v -> { z.musicWidget = v; z.save(); }));
        r.add(toggle("Clock", () -> z.clockWidget, v -> { z.clockWidget = v; z.save(); }));
        r.add(toggle("Profile head", () -> z.profileWidget, v -> { z.profileWidget = v; z.save(); }));
        r.add(toggle("24-hour clock", () -> z.clock24h, v -> { z.clock24h = v; z.save(); }));
        r.add(toggle("Animated background", () -> z.titleBackground, v -> { z.titleBackground = v; z.save(); }));
        r.add(header("EFFECTS"));
        r.add(toggle("Frosted glass", () -> z.fxGlass, v -> { z.fxGlass = v; z.save(); }));
        r.add(toggle("Zerow menu blur", () -> z.fxBlur, v -> { z.fxBlur = v; z.save(); }));
        r.add(toggle("Bloom glow", () -> z.fxBloom, v -> { z.fxBloom = v; z.save(); }));
        r.add(toggle("Holographic heads", () -> z.fxHolo, v -> { z.fxHolo = v; z.save(); }));
        r.add(toggle("Zerow style for all menus", () -> z.vanillaSkin, v -> { z.vanillaSkin = v; z.save(); }));
        r.add(header("PRIVACY"));
        r.add(toggle("Ask before outside packs", () -> z.guardPacks, v -> { z.guardPacks = v; z.save(); }));
        r.add(toggle("Ask before server moves", () -> z.guardTransfers, v -> { z.guardTransfers = v; z.save(); }));
        r.add(toggle("Warn about IP loggers", () -> z.guardLinks, v -> { z.guardLinks = v; z.save(); }));
        if (!z.trustedHosts.isEmpty()) {
            r.add(button("Forget approved sites (" + z.trustedHosts.size() + ")", Icons.SHIELD, ZButton.Style.GHOST, b -> {
                z.trustedHosts.clear();
                z.save();
                zerowDirty = true;
            }));
        }
        r.add(header("BACKGROUND"));
        r.add(slider("FPS when tabbed out", 0, 60, 5, z.unfocusedFps, v -> v == 0 ? "off" : String.valueOf(v), v -> { z.unfocusedFps = v; }, z::save));
        if (Bridge.connected()) {
            r.add(header("LAUNCHER"));
            r.add(button("Open AI Doctor", Icons.SHIELD, ZButton.Style.GHOST, b -> openLauncher("doctor")));
            r.add(button("Open ZerowClient settings", Icons.GEAR, ZButton.Style.GHOST, b -> openLauncher("settings")));
        }
        return r;
    }

    // ------------------------------------------------------------------ friends tab
    private int friendsSeen = -1;

    private List<Row> friendRows() {
        friendsSeen = net.zerow.client.link.Friends.version;
        List<Row> rows = new ArrayList<>();
        if (!net.zerow.client.link.Friends.enabled) {
            rows.add(header("FRIENDS"));
            rows.add(text(net.zerow.client.link.Friends.reason.isEmpty() ? "Start the game from ZerowClient to use friends." : net.zerow.client.link.Friends.reason));
            return rows;
        }
        boolean host = net.zerow.client.link.Friends.canHost();
        rows.add(header("YOUR WORLD"));
        rows.add(text(host ? (net.zerow.client.link.Friends.hostingOpen ? "Open: friends connect directly." : "Invite a friend, or let all in.") : "Open a singleplayer world first."));
        if (host) rows.add(toggle("Join without asking", () -> net.zerow.client.link.Friends.openToFriends, v -> net.zerow.client.link.Friends.setOpen(v)));
        if (!net.zerow.client.link.Friends.joinRequests.isEmpty()) {
            rows.add(header("WANTS TO JOIN"));
            for (var r : net.zerow.client.link.Friends.joinRequests) rows.add(pair("Allow " + r.name(), Icons.CHECK, ZButton.Style.GOLD, () -> net.zerow.client.link.Friends.answer(r.uuid(), true), "Deny", () -> net.zerow.client.link.Friends.answer(r.uuid(), false)));
        }
        List<net.zerow.client.link.Friends.Friend> invites = net.zerow.client.link.Friends.friends.stream().filter(f -> f.inviteWorld() != null).toList();
        if (!invites.isEmpty()) {
            rows.add(header("INVITES"));
            for (var f : invites) rows.add(button("Join " + f.name() + " · " + f.inviteWorld(), Icons.JOIN, ZButton.Style.GOLD, b -> net.zerow.client.link.Friends.action("join", f.uuid())));
        }
        if (!net.zerow.client.link.Friends.incoming.isEmpty()) {
            rows.add(header("FRIEND REQUESTS"));
            for (var r : net.zerow.client.link.Friends.incoming) rows.add(pair("Accept " + r.name(), Icons.ADDFRIEND, ZButton.Style.GOLD, () -> net.zerow.client.link.Friends.action("accept", r.uuid()), "Deny", () -> net.zerow.client.link.Friends.action("decline", r.uuid())));
        }
        List<net.zerow.client.link.Friends.Friend> on = net.zerow.client.link.Friends.friends.stream().filter(net.zerow.client.link.Friends.Friend::online).toList();
        rows.add(header("ONLINE · " + on.size() + " / " + net.zerow.client.link.Friends.friends.size()));
        if (net.zerow.client.link.Friends.friends.isEmpty()) rows.add(text("No friends yet: add them under All friends."));
        else if (on.isEmpty()) rows.add(text("Nobody is online right now."));
        for (var f : on) {
            boolean join = f.status() != null && f.status().joinable();
            String st = f.status() != null ? f.status().describe(true) : "In the launcher";
            Runnable chat = () -> mc.setScreen(new FriendsScreen(screen, f.uuid()));
            if (host) rows.add(pair(f.name() + " · " + st, Icons.CHAT, ZButton.Style.GHOST, chat, "Invite", () -> net.zerow.client.link.Friends.action("invite", f.uuid())));
            else if (join) rows.add(pair(f.name() + " · " + st, Icons.CHAT, ZButton.Style.GHOST, chat, "Join", () -> net.zerow.client.link.Friends.action("join", f.uuid())));
            else rows.add(button(f.name() + " · " + st, Icons.CHAT, ZButton.Style.GHOST, b -> chat.run()));
        }
        return rows;
    }

    /** A wide button with a small action button on its right. */
    private Row pair(String l, Icons icon, ZButton.Style st, Runnable a, String l2, Runnable a2) {
        return new Row(22, (x, y, w) -> {
            int bw = 46;
            add(new ZButton(x, y, w - bw - 4, 18, Text.literal(l), st, b -> a.run()).icon(icon));
            add(new ZButton(x + w - bw, y, bw, 18, Text.literal(l2), st == ZButton.Style.GOLD ? ZButton.Style.GHOST : ZButton.Style.GOLD, b -> a2.run()));
        });
    }

    private void friendsFooter() {
        int by = cy + ch - FOOTER_H + 4, bw = (cw - 4) / 2;
        add(new ZButton(cx, by, bw, 18, Text.literal("All friends"), ZButton.Style.GOLD, b -> mc.setScreen(new FriendsScreen(screen))).icon(Icons.FRIENDS));
        add(new ZButton(cx + bw + 4, by, cw - bw - 4, 18, Text.literal("Launcher"), ZButton.Style.GHOST, b -> openLauncher("friends")).icon(Icons.LINK));
    }

    /** Called every frame: rebuild the friends tab when the friends state changes. */
    public void tickFriends() {
        if (tab == Tab.FRIENDS && friendsSeen != net.zerow.client.link.Friends.version) { contentAt = Gfx.now() - 10000; buildTab(); }
        if (zerowDirty) { zerowDirty = false; if (tab == Tab.ZEROW) { contentAt = Gfx.now() - 10000; buildTab(); } }
    }

    private void footer(Icons icon, String reloadLabel, Runnable reload, Runnable openFolder) {
        int by = cy + ch - FOOTER_H + 4, bw = (cw - 4) / 2;
        add(new ZButton(cx, by, bw, 18, Text.literal(reloadLabel), ZButton.Style.GOLD, b -> reload.run()).icon(icon));
        add(new ZButton(cx + bw + 4, by, cw - bw - 4, 18, Text.literal("Folder"), ZButton.Style.GHOST, b -> openFolder.run()).icon(Icons.FOLDER));
    }

    private static void openLauncher(String page) {
        JsonObject m = new JsonObject();
        m.addProperty("type", "openLauncher");
        m.addProperty("page", page);
        Bridge.send(m);
    }

    private static String clouds(CloudRenderMode m) { return m == CloudRenderMode.OFF ? "Off" : m == CloudRenderMode.FAST ? "Fast" : "Fancy"; }
    private static String particles(ParticlesMode m) { return m == ParticlesMode.ALL ? "All" : m == ParticlesMode.DECREASED ? "Less" : "Minimal"; }

    public void removed() {
        if (optionsChanged) mc.options.write();
        optionsChanged = false;
    }

    // ------------------------------------------------------------------ drawing (before widgets)
    public void renderBackground(DrawContext c, int mouseX, int mouseY) {
        tickFriends();
        net.zerow.client.render.Fx.backdrop(c, 0);   // no-op when Minecraft already blurred this frame
        net.zerow.client.render.Fx.bloom(0.26f);
        long t = Gfx.now();
        float railP = Motion.p(openedAt, 0, 460), panelP = Motion.p(openedAt, 60, 520), midP = Motion.p(openedAt, 120, 650);
        float ra = Motion.outCubic(railP * 1.4f), pa = Motion.outCubic(panelP * 1.4f), ma = Motion.outCubic(midP * 1.3f);

        // ---- left rail: slides in from the left
        Motion.push(c, -48 * (1 - Motion.outCubic(railP)), 0);
        Gfx.glass(c, railX, railY, railW, railH, 9, ra, Theme.GLASS);
        Sdf.discGlow(c, railX + railW / 2f, railY + 17, 7, 7, Theme.alpha(0x30FFFFFF, ra * (0.7f + 0.3f * Gfx.pulse(3000))));
        float lsc = Motion.lerp(0.4f, 1f, Motion.outBack(Motion.p(openedAt, 140, 600)));
        Motion.pushScale(c, railX + railW / 2f, railY + 17, lsc, lsc);
        Textures.drawLogo(c, railX + railW / 2f, railY + 17, railW - 3, Theme.alpha(0xFFE6E6E6, ra));
        float sweep = ((t - openedAt) % 6000) / 1300f;          // light sweep over the logo
        if (sweep <= 1) Textures.drawLogo(c, railX + railW / 2f, railY + 17, railW - 3, Theme.alpha(0xFFFFFFFF, ra), -0.4f + sweep * 1.8f);
        Motion.pop(c);
        Sdf.rect4(c, railX + 6, railY + 33, (railW - 12) * Motion.outCubic(Motion.p(openedAt, 250, 400)), 0.7f, 0.35f,
                Theme.alpha(0x10F2F2F2, ra), Theme.alpha(0x88F2F2F2, ra), Theme.alpha(0x88F2F2F2, ra), Theme.alpha(0x10F2F2F2, ra));
        // a light that glides to the selected tab
        float targetY = railY + 40 + tab.ordinal() * tabStep + Math.min(24, tabStep - 2) / 2f;
        indicatorY = Float.isNaN(indicatorY) ? targetY : indicatorY + (targetY - indicatorY) * 0.22f;
        Sdf.glow(c, railX + 1, indicatorY - 11, railW - 2, 22, 6, 6, Theme.alpha(0x26FFFFFF, ra));
        Motion.pop(c);

        // ---- centre: clock + date above the hologram (digits roll), frame opens out, plate rises
        LocalDateTime now = LocalDateTime.now();
        String clock = now.format(DateTimeFormatter.ofPattern(ZerowConfig.INSTANCE.clock24h ? "HH:mm" : "h:mm", Locale.ENGLISH));
        String date = now.format(DateTimeFormatter.ofPattern("EEE · d MMM", Locale.ENGLISH)).toUpperCase(Locale.ENGLISH);
        clockRoll.update(clock, t, openedAt + 250);
        dateRoll.update(date, t, openedAt + 330);
        float clockY = Math.max(6, headCy - ringR - 26);
        float cwid = Gfx.font().getWidth(clock) * 1.5f;
        clockRoll.draw(c, headCx - cwid / 2f, clockY, 1.5f, Theme.alpha(Theme.GOLD_HI, ma), true);
        float dw = Gfx.font().getWidth(date) * 0.6f;
        dateRoll.draw(c, headCx - dw / 2f, clockY + 13, 0.6f, Theme.alpha(Theme.MUTED, ma), false);
        float railLen = 24 * Motion.outCubic(Motion.p(openedAt, 380, 450));
        for (int s = -1; s <= 1; s += 2) {
            float x0 = headCx + s * (cwid / 2f + 6), x1 = x0 + s * railLen;
            Sdf.rect4(c, Math.min(x0, x1), clockY + 6, Math.abs(x1 - x0), 0.7f, 0.35f,
                    Theme.alpha(s < 0 ? 0x00F2F2F2 : 0x99F2F2F2, ma), Theme.alpha(s < 0 ? 0x99F2F2F2 : 0x00F2F2F2, ma),
                    Theme.alpha(s < 0 ? 0x99F2F2F2 : 0x00F2F2F2, ma), Theme.alpha(s < 0 ? 0x00F2F2F2 : 0x99F2F2F2, ma));
        }
        // corner brackets: open out from the head, then breathe
        float open = Motion.lerp(0.55f, 1f, Motion.outBack(midP)) + 0.012f * Gfx.pulse(3600);
        float bs = (ringR * 2 + 20) * open, bx = headCx - bs / 2f, by = headCy - bs / 2f;
        Gfx.brackets(c, Math.round(bx), Math.round(by), Math.round(bs), Math.round(bs), 8, Theme.alpha(0xAAF2F2F2, ma));
        float plP = Motion.p(openedAt, 300, 500);
        Motion.push(c, 0, 10 * (1 - Motion.outCubic(plP)));
        if (plP > 0) HeadHologram.plate(c, headCx, plateTop, zoneW - 8);
        Motion.pop(c);

        // ---- right panel: slides in from the right
        Motion.push(c, 60 * (1 - Motion.outCubic(panelP)), 0);
        Sdf.glow(c, px, py, pw, ph, 10, 14, Theme.alpha(0x14F2F2F2, pa));
        Gfx.glass(c, px, py, pw, ph, 10, pa, Theme.GLASS);
        Gfx.brackets(c, px, py, pw, ph, 8, Theme.alpha(Theme.GOLD, pa));
        // header: icon pops, title types in on every tab change
        float hp = Motion.p(contentAt - 60, 0, 420);
        float isc = Motion.lerp(0.5f, 1f, Motion.outBack(hp));
        Motion.pushScale(c, px + 17, py + 15, isc, isc);
        Gfx.socket(c, px + 17, py + 15, 7.5f, true, pa);
        tab.icon.draw(c, px + 17, py + 15, 8.5f, Theme.alpha(0xFFFFFFFF, pa));
        Motion.pop(c);
        String title = tab.title.toUpperCase(Locale.ROOT);
        Gfx.text(c, title.substring(0, Math.round(title.length() * Motion.clamp01(hp * 1.6f))), px + 30, py + 11, Theme.alpha(Theme.GOLD_HI, pa), true);
        String right = tab == Tab.GAME ? "PAUSED" : "ZEROW";
        float pausedA = tab == Tab.GAME ? 0.65f + 0.35f * Gfx.pulse(2400) : 1f;
        Gfx.textScaled(c, right, px + pw - 10 - Gfx.font().getWidth(right) * 0.65f, py + 13, 0.65f, Theme.alpha(Theme.DIM, pa * pausedA), false);
        float sepW = cw * Motion.outCubic(Motion.p(contentAt - 60, 0, 500));
        Sdf.rect4(c, cx, py + 24, sepW, 0.8f, 0.4f, Theme.alpha(0x99F2F2F2, pa), Theme.alpha(0x10FFFFFF, pa), Theme.alpha(0x10FFFFFF, pa), Theme.alpha(0x99F2F2F2, pa));
        float spark = (t % 3800) / 3800f;                        // a spark runs along the separator
        Sdf.discGlow(c, cx + sepW * spark, py + 24.4f, 0.7f, 3, Theme.alpha(0xAAFFFFFF, pa * (float) Math.sin(spark * Math.PI)));
        Motion.pop(c);

        Motion.push(c, 60 * (1 - Motion.outCubic(panelP)), 0);
        if (tab == Tab.GAME) drawVanillaSkins(c, pa);
        if (tab == Tab.SHADERS && !Shaders.available()) {
            float ep = Motion.outCubic(cascade(0));
            float my = cy + ch / 2f - 24 + 8 * (1 - ep) + (float) Math.sin(t / 900.0) * 1.2f;
            Gfx.socket(c, cx + cw / 2f, my - 14, 11, false, pa * ep);
            Icons.SUN.draw(c, cx + cw / 2f, my - 14, 11, Theme.alpha(Theme.GOLD, pa * ep));
            Sdf.ring(c, cx + cw / 2f, my - 14, 14, 0.6f, 8, 0.4f, (t % 8000) / 8000f * 6.2832f, Theme.alpha(0x55FFFFFF, pa * ep));
            Gfx.textCentered(c, "Shader support is off", cx + cw / 2, Math.round(my + 4), Theme.alpha(Theme.TEXT, pa * ep));
            Gfx.textScaled(c, "Turn it on in ZerowClient → Content → Shaders.", cx + cw / 2f - Gfx.font().getWidth("Turn it on in ZerowClient → Content → Shaders.") * 0.35f, my + 18, 0.7f, Theme.alpha(Theme.MUTED, pa * ep), false);
            Gfx.textScaled(c, "It installs Iris + Sodium, which shader packs need.", cx + cw / 2f - Gfx.font().getWidth("It installs Iris + Sodium, which shader packs need.") * 0.35f, my + 27, 0.7f, Theme.alpha(Theme.DIM, pa * ep), false);
        }
        for (Label l : labels) {
            float lp = Motion.outCubic(cascade(l.seq));
            if (lp <= 0) continue;
            float la = pa * lp, off = 18 * slideDir * (1 - lp);
            if (l.header) {
                Gfx.textScaled(c, l.text, l.x + off, l.y, 0.65f, Theme.alpha(Theme.GOLD, la), false);
                float tw = Gfx.font().getWidth(l.text) * 0.65f;
                Sdf.rect4(c, l.x + tw + 5 + off, l.y + 2.5f, (l.w - tw - 5) * lp, 0.6f, 0.3f, Theme.alpha(0x66F2F2F2, la), Theme.alpha(0x00F2F2F2, la), Theme.alpha(0x00F2F2F2, la), Theme.alpha(0x66F2F2F2, la));
            } else {
                Gfx.textScaled(c, Gfx.fit(l.text, l.w), l.x + off, l.y, 1f, Theme.alpha(Theme.MUTED, la), false);
            }
        }
        Motion.pop(c);
    }

    private void drawVanillaSkins(DrawContext c, float pa) {
        int i = 0;
        for (ClickableWidget b : vanilla) {
            if (!b.visible) continue;
            float bp = cascade(i++);
            if (bp <= 0) continue;
            boolean hot = b.active && (b.isHovered() || b.isFocused());
            float hv = hovers.getOrDefault(b, 0f);
            hv += ((hot ? 1f : 0f) - hv) * 0.3f;
            hovers.put(b, hv);
            ZButton.Style st = b == returnButton ? ZButton.Style.GOLD : b == exitButton ? ZButton.Style.DANGER : ZButton.Style.GHOST;
            Motion.push(c, 18 * slideDir * (1 - Motion.outCubic(bp)), -hv * 0.8f);
            ZButton.paint(c, st, b.getX(), b.getY(), b.getWidth(), b.getHeight(), b.getMessage().getString(), Icons.forVanilla(b.getMessage()), hv, b.active, false, pa * Motion.outCubic(bp * 1.3f));
            Motion.pop(c);
        }
    }
}
