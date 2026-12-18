package net.zerow.client.ui;

import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.client.gui.widget.ClickableWidget;
import net.minecraft.client.gui.widget.TextFieldWidget;
import net.minecraft.client.input.KeyInput;
import net.minecraft.text.OrderedText;
import net.minecraft.text.Text;
import net.zerow.client.ZerowConfig;
import net.zerow.client.link.Bridge;
import net.zerow.client.link.Friends;
import net.zerow.client.render.Sdf;
import org.lwjgl.glfw.GLFW;

import java.util.ArrayList;
import java.util.List;

/**
 * ZerowClient friends, in game: friend list with live status, requests, chat, invite and
 * join. Everything goes through the launcher (verified, direct, encrypted connections).
 */
public class FriendsScreen extends Screen {
    private final Screen parent;
    private TextFieldWidget addField, msgField;
    private final List<ClickableWidget> dynamic = new ArrayList<>();
    private String selected;
    private int seenVersion = -1, listScroll, chatScroll;
    private long openedAt;
    // layout
    private int lx, ly, lw, lh, rx, ry, rw, rh, listTop, listBottom, chatTop, chatBottom;

    public FriendsScreen(Screen parent) {
        super(Text.literal("Friends"));
        this.parent = parent;
    }

    public FriendsScreen(Screen parent, String select) {
        this(parent);
        this.selected = select;
    }

    @Override
    protected void init() {
        openedAt = Gfx.now();
        int m = 8;
        lw = Math.max(130, Math.min(176, width * 32 / 100));
        lx = m; ly = m; lh = height - 2 * m;
        rx = lx + lw + 6; ry = m; rw = width - rx - m; rh = height - 2 * m;
        String addText = addField != null ? addField.getText() : "", msgText = msgField != null ? msgField.getText() : "";
        addField = new TextFieldWidget(textRenderer, lx + 12, ly + 33, lw - 12 - 24 - 12, 10, Text.literal("Add friend"));
        addField.setDrawsBackground(false);
        addField.setMaxLength(16);
        addField.setPlaceholder(Text.literal("§7Add by Minecraft name"));
        addField.setText(addText);
        msgField = new TextFieldWidget(textRenderer, rx + 14, ry + rh - 19, rw - 16 - 26 - 12, 10, Text.literal("Message"));
        msgField.setDrawsBackground(false);
        msgField.setMaxLength(500);
        msgField.setPlaceholder(Text.literal("§7Message"));
        msgField.setText(msgText);
        seenVersion = -1;
        rebuild();
        Friends.action("refresh", null);
        if (selected != null) Friends.action("chat", selected);
    }

    /** Rebuilds the widgets from the latest friends state. */
    private void rebuild() {
        clearChildren();
        dynLabels.clear();
        dynamic.clear();
        seenVersion = Friends.version;
        ZButton close = new ZButton(width - 8 - 8 - 20, 8 + 8, 20, 18, Text.literal(""), ZButton.Style.GHOST, b -> close()).icon(Icons.CLOSE);
        addDrawableChild(close);
        if (!Friends.enabled) {
            addDrawableChild(new ZButton(width / 2 - 60, height / 2 + 18, 120, 18, Text.literal("Open launcher"), ZButton.Style.GOLD, b -> {
                com.google.gson.JsonObject o = new com.google.gson.JsonObject();
                o.addProperty("type", "openLauncher");
                o.addProperty("page", "friends");
                Bridge.send(o);
            }).icon(Icons.LINK));
            return;
        }
        addDrawableChild(addField);
        addDrawableChild(new ZButton(lx + lw - 8 - 20, ly + 29, 20, 16, Text.literal(""), ZButton.Style.GOLD, b -> addFriend()).icon(Icons.ADDFRIEND));

        // ---- left list: join requests, friend requests, friends
        listTop = ly + 52; listBottom = ly + lh - 6;
        int y = listTop - listScroll;
        for (Friends.Req r : Friends.joinRequests) {
            y = reqRow(y, r, "wants to join", () -> Friends.answer(r.uuid(), true), () -> Friends.answer(r.uuid(), false), "Allow");
        }
        for (Friends.Req r : Friends.incoming) {
            y = reqRow(y, r, "friend request", () -> Friends.action("accept", r.uuid()), () -> Friends.action("decline", r.uuid()), "Accept");
        }
        for (Friends.Req r : Friends.outgoing) {
            y = reqRow(y, r, "pending", null, () -> Friends.action("decline", r.uuid()), null);
        }
        if (!Friends.joinRequests.isEmpty() || !Friends.incoming.isEmpty() || !Friends.outgoing.isEmpty()) y += 6;
        for (Friends.Friend f : Friends.friends) {
            if (y >= listTop && y + 22 <= listBottom) dyn(new FriendRow(lx + 6, y, lw - 12, f));
            y += 24;
        }
        if (selected != null && Friends.find(selected) == null) selected = null;

        // ---- right: hosting, selected friend, chat
        dyn(new ZToggle(rx + rw - 10 - 24 - 124, ry + 9, 124, "Join without asking", null, () -> Friends.openToFriends, v -> Friends.setOpen(v)));
        Friends.Friend f = selected != null ? Friends.find(selected) : null;
        if (f != null) {
            int bx = rx + rw - 10;
            boolean joinable = f.online() && f.status() != null && f.status().joinable();
            if (joinable || f.inviteWorld() != null) {
                bx -= 64;
                dyn(new ZButton(bx, ry + 44, 64, 18, Text.literal(f.inviteWorld() != null ? "Join" : "Join"), ZButton.Style.GOLD, b -> { Friends.action("join", f.uuid()); close(); }).icon(Icons.JOIN));
            }
            if (f.online() && Friends.canHost()) {
                bx -= 68;
                dyn(new ZButton(bx, ry + 44, 64, 18, Text.literal("Invite"), ZButton.Style.GHOST, b -> Friends.action("invite", f.uuid())).icon(Icons.INVITE));
            }
            chatTop = ry + 70; chatBottom = ry + rh - 28;
            addDrawableChild(msgField);
            dyn(new ZButton(rx + rw - 10 - 22, ry + rh - 23, 22, 16, Text.literal(""), ZButton.Style.GOLD, b -> sendMessage()).icon(Icons.SEND));
        }
    }

    private int reqRow(int y, Friends.Req r, String what, Runnable yes, Runnable no, String yesLabel) {
        if (y >= listTop && y + 20 <= listBottom) {
            int x = lx + 6, w = lw - 12;
            if (yes != null) dyn(new ZButton(x + w - 42, y + 3, 20, 14, Text.literal(""), ZButton.Style.GOLD, b -> yes.run()).icon(Icons.CHECK));
            dyn(new ZButton(x + w - 20, y + 3, 20, 14, Text.literal(""), ZButton.Style.GHOST, b -> no.run()).icon(Icons.CLOSE));
            dynLabels.add(new Object[]{x, y, r.name(), what, w - (yes != null ? 46 : 24)});
        }
        return y + 22;
    }

    private final List<Object[]> dynLabels = new ArrayList<>();

    private void dyn(ClickableWidget w) { dynamic.add(w); addDrawableChild(w); }

    private void addFriend() {
        String n = addField.getText().trim();
        if (n.isEmpty()) return;
        Friends.action("add", null, n);
        addField.setText("");
    }

    private void sendMessage() {
        String t = msgField.getText().trim();
        if (t.isEmpty() || selected == null) return;
        Friends.action("msg", selected, t);
        msgField.setText("");
        chatScroll = 0;
    }

    void select(String uuid) {
        selected = uuid;
        chatScroll = 0;
        Friends.action("chat", uuid);
        seenVersion = -1;
    }

    @Override
    public boolean keyPressed(KeyInput input) {
        int k = input.key();
        if (k == GLFW.GLFW_KEY_ENTER || k == GLFW.GLFW_KEY_KP_ENTER) {
            if (msgField != null && msgField.isFocused()) { sendMessage(); return true; }
            if (addField != null && addField.isFocused()) { addFriend(); return true; }
        }
        return super.keyPressed(input);
    }

    @Override
    public boolean mouseScrolled(double mx, double my, double h, double v) {
        if (mx < rx) { listScroll = Math.max(0, listScroll - (int) (v * 18)); seenVersion = -1; return true; }
        chatScroll = Math.max(0, chatScroll + (int) (v * 18));
        return true;
    }

    @Override
    public void close() { client.setScreen(parent); }

    @Override
    public void renderBackground(DrawContext c, int mouseX, int mouseY, float delta) {
        if (client != null && client.world != null) {
            super.renderBackground(c, mouseX, mouseY, delta);
            net.zerow.client.render.Fx.backdrop(c, 0);
            net.zerow.client.render.Fx.bloom(0.26f);
            return;
        }
        Sdf.rect(c, 0, 0, width, height, 0, 0xFF000000, 0xFF000000);
        if (ZerowConfig.INSTANCE.titleBackground) Sdf.background(c, width, height, 1f);
        Sdf.rect(c, 0, 0, width, height, 0, 0x66000000, 0x99000000);
        net.zerow.client.render.Fx.backdrop(c, 0);
        net.zerow.client.render.Fx.bloom(0.26f);
    }

    @Override
    public void render(DrawContext c, int mouseX, int mouseY, float delta) {
        // (Minecraft draws the background itself before render(); drawing it again would blur twice)
        if (seenVersion != Friends.version) { String keepSel = selected; rebuild(); selected = keepSel; }
        float op = Motion.p(openedAt, 0, 380), a = Motion.outCubic(op * 1.4f);
        if (!Friends.enabled) {
            Gfx.glass(c, width / 2f - 130, height / 2f - 46, 260, 92, 12, a, Theme.GLASS);
            Icons.FRIENDS.draw(c, width / 2f, height / 2f - 26, 16, Theme.alpha(0xFFFFFFFF, a));
            Gfx.textCentered(c, "Friends are off", width / 2, height / 2 - 10, Theme.alpha(Theme.TEXT, a));
            String r = Friends.reason.isEmpty() ? "Start the game from ZerowClient to use friends." : Friends.reason;
            List<OrderedText> lines = textRenderer.wrapLines(Text.literal(r), 230);
            for (int i = 0; i < Math.min(2, lines.size()); i++) c.drawCenteredTextWithShadow(textRenderer, lines.get(i), width / 2, height / 2 + 2 + i * 9, Theme.alpha(Theme.MUTED, a));
            super.render(c, mouseX, mouseY, delta);
            return;
        }
        // left panel
        Motion.push(c, -20 * (1 - Motion.outCubic(op)), 0);
        Gfx.glass(c, lx, ly, lw, lh, 10, a, Theme.GLASS);
        Gfx.brackets(c, lx, ly, lw, lh, 7, Theme.alpha(Theme.GOLD, a));
        Icons.FRIENDS.draw(c, lx + 15, ly + 13, 11, Theme.alpha(0xFFFFFFFF, a));
        Gfx.text(c, "FRIENDS", lx + 26, ly + 9, Theme.alpha(Theme.GOLD_HI, a), true);
        String sub = Friends.ready ? Friends.online + " online" : "connecting...";
        Gfx.textScaled(c, sub, lx + lw - 10 - Gfx.font().getWidth(sub) * 0.65f, ly + 11, 0.65f, Theme.alpha(Friends.ready ? Theme.MUTED : Theme.DIM, a), false);
        Gfx.glass(c, lx + 6, ly + 27, lw - 12 - 24, 20, 6, a, 0x80000000);
        Motion.pop(c);
        // right panel
        Motion.push(c, 20 * (1 - Motion.outCubic(op)), 0);
        Gfx.glass(c, rx, ry, rw, rh, 10, a, Theme.GLASS);
        Gfx.brackets(c, rx, ry, rw, rh, 7, Theme.alpha(Theme.GOLD, a));
        boolean host = Friends.canHost();
        String world = host ? (Friends.hostingOpen ? "Hosting your world" : "In your world") : "Your world";
        Icons.ZEROW.draw(c, rx + 16, ry + 18, 11, Theme.alpha(0xFFFFFFFF, a));
        Gfx.text(c, world, rx + 28, ry + 9, Theme.alpha(Theme.TEXT, a), true);
        int subMax = Math.round((rw - 28 - 10 - 24 - 124 - 8) / 0.62f);
        Gfx.textScaled(c, Gfx.fit(host ? (Friends.hostingOpen ? "Friends connect directly to your game" : "Invite a friend to open it") : "Open a singleplayer world to invite", subMax),
                rx + 28, ry + 20, 0.62f, Theme.alpha(Theme.DIM, a), false);
        Sdf.rect4(c, rx + 10, ry + 34, rw - 20, 0.7f, 0.35f, Theme.alpha(0x66F2F2F2, a), Theme.alpha(0x10FFFFFF, a), Theme.alpha(0x10FFFFFF, a), Theme.alpha(0x66F2F2F2, a));
        Friends.Friend f = selected != null ? Friends.find(selected) : null;
        if (f == null) {
            Icons.CHAT.draw(c, rx + rw / 2f, ry + rh / 2f - 14, 18, Theme.alpha(0xAAFFFFFF, a));
            Gfx.textCentered(c, Friends.friends.isEmpty() ? "Add a friend on the left" : "Pick a friend", rx + rw / 2, Math.round(ry + rh / 2f + 2), Theme.alpha(Theme.TEXT, a));
            Gfx.textScaled(c, "They need ZerowClient too. No port forwarding needed.", rx + rw / 2f - Gfx.font().getWidth("They need ZerowClient too. No port forwarding needed.") * 0.31f, ry + rh / 2f + 14, 0.62f, Theme.alpha(Theme.DIM, a), false);
        } else {
            // header
            float hx = rx + 24, hy = ry + 53;
            Sdf.hex(c, hx, hy, 13, Theme.alpha(0xFF262626, a), Theme.alpha(0xFF0A0A0A, a));
            Sdf.hexStroke(c, hx, hy, 13, 0.8f, Theme.alpha(f.online() ? 0xFFFFFFFF : 0x66FFFFFF, a), Theme.alpha(0x44FFFFFF, a));
            Head3D.draw(c, Textures.friendSkin(f.uuid()), Textures.friendSkinHeight(f.uuid()), hx, hy + 0.4f, 10.5f, (float) Math.sin(Gfx.now() / 1600.0) * 0.4f, 0.25f, a);
            Gfx.text(c, f.name(), rx + 42, ry + 44, Theme.alpha(Theme.TEXT, a), true);
            String st = f.inviteWorld() != null ? "Invited you to \"" + f.inviteWorld() + "\"" : (f.status() != null ? f.status().describe(f.online()) : (f.online() ? "In the launcher" : "Offline"));
            Gfx.textScaled(c, Gfx.fit(st, Math.round((rw - 200) / 0.65f)), rx + 42, ry + 55, 0.65f, Theme.alpha(f.online() ? Theme.GOLD_HI : Theme.DIM, a), false);
            // chat
            drawChat(c, f, a);
            Gfx.glass(c, rx + 8, ry + rh - 25, rw - 16 - 26, 20, 6, a, 0x80000000);
        }
        Motion.pop(c);
        // request rows (labels drawn under their buttons)
        for (Object[] l : dynLabels) {
            int x = (int) l[0], y = (int) l[1];
            Sdf.rect(c, x, y, lw - 12, 20, 5, Theme.alpha(0x14FFFFFF, a), Theme.alpha(0x0AFFFFFF, a));
            Gfx.text(c, Gfx.fit((String) l[2], (int) l[4]), x + 5, y + 3, Theme.alpha(Theme.TEXT, a), false);
            Gfx.textScaled(c, ((String) l[3]).toUpperCase(java.util.Locale.ROOT), x + 5, y + 12.5f, 0.55f, Theme.alpha(Theme.DIM, a), false);
        }
        super.render(c, mouseX, mouseY, delta);
    }

    private void drawChat(DrawContext c, Friends.Friend f, float a) {
        List<Friends.Msg> msgs = Friends.chat(f.uuid());
        int maxW = Math.min(220, (rw - 30) * 3 / 4);
        c.enableScissor(rx + 6, chatTop, rx + rw - 6, chatBottom);
        int y = chatBottom - 4 + chatScroll;
        if (msgs.isEmpty()) Gfx.textCentered(c, "No messages yet. Say hi.", rx + rw / 2, (chatTop + chatBottom) / 2, Theme.alpha(Theme.DIM, a));
        for (int i = msgs.size() - 1; i >= 0 && y > chatTop - 40; i--) {
            Friends.Msg m = msgs.get(i);
            boolean mine = m.from().equals(Friends.meUuid);
            List<OrderedText> lines = textRenderer.wrapLines(Text.literal(m.text()), maxW - 12);
            int bw = 0;
            for (OrderedText l : lines) bw = Math.max(bw, textRenderer.getWidth(l));
            bw += 12;
            int bh = lines.size() * 10 + 6;
            y -= bh + (mine ? 9 : 4);
            int bx = mine ? rx + rw - 12 - bw : rx + 12;
            if (mine) Sdf.rect(c, bx, y, bw, bh, 6, Theme.alpha(0xFFF2F2F2, a), Theme.alpha(0xFFC8C8C8, a));
            else { Sdf.rect(c, bx, y, bw, bh, 6, Theme.alpha(0x22FFFFFF, a), Theme.alpha(0x14FFFFFF, a)); Sdf.rim(c, bx, y, bw, bh, 6, 0.6f, Theme.alpha(0x33FFFFFF, a), Theme.alpha(0x33FFFFFF, a), Theme.alpha(0x22FFFFFF, a), Theme.alpha(0x22FFFFFF, a)); }
            for (int j = 0; j < lines.size(); j++) c.drawText(textRenderer, lines.get(j), bx + 6, y + 4 + j * 10, Theme.alpha(mine ? 0xFF111111 : Theme.TEXT, a), false);
            if (mine) Gfx.textScaled(c, m.delivered() ? "delivered" : "sending", rx + rw - 12 - Gfx.font().getWidth(m.delivered() ? "delivered" : "sending") * 0.55f, y + bh + 1.5f, 0.55f, Theme.alpha(Theme.DIM, a), false);
        }
        c.disableScissor();
    }

    @Override
    public boolean shouldPause() { return false; }

    /** A friend in the list: head, name, live status, unread / invite badge. */
    private class FriendRow extends ClickableWidget {
        private final Friends.Friend f;
        private float hot;

        FriendRow(int x, int y, int w, Friends.Friend f) {
            super(x, y, w, 22, Text.literal(f.name()));
            this.f = f;
        }

        @Override
        public void onClick(net.minecraft.client.gui.Click click, boolean doubled) { select(f.uuid()); }

        @Override
        protected void renderWidget(DrawContext c, int mouseX, int mouseY, float delta) {
            hot += ((isHovered() ? 1f : 0f) - hot) * 0.3f;
            boolean sel = f.uuid().equals(selected);
            float a = this.alpha * (f.online() || sel ? 1f : 0.6f);
            int x = getX(), y = getY(), w = getWidth();
            if (sel) { Sdf.rect(c, x, y, w, 22, 6, Theme.alpha(0x26FFFFFF, this.alpha), Theme.alpha(0x14FFFFFF, this.alpha)); Sdf.rim(c, x, y, w, 22, 6, 0.6f, Theme.alpha(0x66FFFFFF, this.alpha), Theme.alpha(0x44FFFFFF, this.alpha), Theme.alpha(0x22FFFFFF, this.alpha), Theme.alpha(0x44FFFFFF, this.alpha)); }
            else if (hot > 0.02f) Sdf.rect(c, x, y, w, 22, 6, Theme.alpha(Theme.alpha(0x14FFFFFF, hot), this.alpha), Theme.alpha(Theme.alpha(0x0AFFFFFF, hot), this.alpha));
            float hx = x + 11, hy = y + 11;
            Head3D.draw(c, Textures.friendSkin(f.uuid()), Textures.friendSkinHeight(f.uuid()), hx, hy, 7.5f, hot * 0.5f, 0.25f, a);
            Sdf.disc(c, hx + 6.5f, hy + 6.5f, 2.4f, Theme.alpha(0xFF0C0C0C, this.alpha));
            Sdf.disc(c, hx + 6.5f, hy + 6.5f, 1.6f, Theme.alpha(f.online() ? 0xFFFFFFFF : 0xFF3A3A3A, this.alpha));
            int tw = w - 30 - (f.unread() > 0 || f.inviteWorld() != null ? 14 : 0);
            Gfx.text(c, Gfx.fit(f.name(), tw), x + 22, y + 3, Theme.alpha(Theme.TEXT, a), false);
            String st = f.inviteWorld() != null ? "Invited you to \"" + f.inviteWorld() + "\"" : (f.status() != null ? f.status().describe(f.online()) : (f.online() ? "In the launcher" : "Offline"));
            Gfx.textScaled(c, Gfx.fit(st, Math.round(tw / 0.6f)), x + 22, y + 13, 0.6f, Theme.alpha(f.inviteWorld() != null ? Theme.GOLD_HI : Theme.DIM, a), false);
            if (f.unread() > 0 || f.inviteWorld() != null) {
                String b = f.unread() > 0 ? String.valueOf(Math.min(99, f.unread())) : "!";
                float bx = x + w - 9, by = y + 11;
                Sdf.disc(c, bx, by, 5.5f, Theme.alpha(0xFFFFFFFF, this.alpha));
                Gfx.textScaled(c, b, bx - Gfx.font().getWidth(b) * 0.35f, by - 3, 0.7f, Theme.alpha(0xFF111111, this.alpha), false);
            }
        }

        @Override
        protected void appendClickableNarrations(net.minecraft.client.gui.screen.narration.NarrationMessageBuilder b) {
            appendDefaultNarrations(b);
        }
    }
}
