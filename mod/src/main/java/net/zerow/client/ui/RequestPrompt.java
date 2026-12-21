package net.zerow.client.ui;

import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.screen.narration.NarrationMessageBuilder;
import net.minecraft.client.gui.widget.ClickableWidget;
import net.minecraft.text.Text;
import net.zerow.client.link.Friends;
import net.zerow.client.render.Sdf;

/**
 * A friend request card that pops up on the title screen and in the pause menu with Accept and Deny,
 * so a request sent by Minecraft name can be answered right where you are. The card is a widget of
 * its own (drawn first, never takes clicks) and places its two buttons each frame.
 */
public final class RequestPrompt extends ClickableWidget {
    public static final int W = 154, H = 50;

    private final ZButton accept, deny;
    private String showing = "";
    private long shownAt;
    private float in;

    public RequestPrompt(int x, int y) {
        super(x, y, W, H, Text.literal("Friend request"));
        this.active = false;   // the card itself never catches clicks; its buttons do
        accept = new ZButton(0, 0, 58, 14, Text.literal("Accept"), ZButton.Style.GOLD, b -> answer(true));
        accept.icon(Icons.CHECK);
        deny = new ZButton(0, 0, 50, 14, Text.literal("Deny"), ZButton.Style.GHOST, b -> answer(false));
        deny.icon(Icons.CLOSE);
        accept.visible = deny.visible = false;
    }

    public ZButton acceptButton() { return accept; }
    public ZButton denyButton() { return deny; }

    private static Friends.Req current() {
        var list = Friends.incoming;
        return list.isEmpty() ? null : list.get(0);
    }

    private void answer(boolean yes) {
        Friends.Req r = current();
        if (r == null) return;
        Friends.action(yes ? "accept" : "decline", r.uuid());
        // hide at once; the launcher's update removes the request a moment later
        showing = "answered:" + r.uuid();
        accept.visible = deny.visible = false;
    }

    @Override
    protected void renderWidget(DrawContext c, int mouseX, int mouseY, float delta) {
        Friends.Req r = current();
        boolean show = r != null && !showing.equals("answered:" + r.uuid());
        if (show && !showing.equals(r.uuid())) { showing = r.uuid(); shownAt = Gfx.now(); in = 0; }
        in += ((show ? 1f : 0f) - in) * 0.25f;
        accept.visible = deny.visible = show;
        if (!show && in < 0.02f) return;

        float a = Motion.outCubic(in) * this.alpha;
        float slide = (1 - Motion.outCubic(in)) * -10;
        int x = getX(), y = Math.round(getY() + slide);
        Gfx.glass(c, x, y, W, H, 6, a, Theme.GLASS);
        // a light pulse along the edge while it waits
        float pulse = 0.5f + 0.5f * (float) Math.sin((Gfx.now() - shownAt) / 420.0);
        Sdf.rim(c, x, y, W, H, 6, 0.9f, Theme.alpha(Theme.alpha(0xFFFFFFFF, 0.35f + 0.35f * pulse), a), Theme.alpha(0x44FFFFFF, a), Theme.alpha(0x22FFFFFF, a), Theme.alpha(0x44FFFFFF, a));

        if (r != null) {
            float hx = x + 15, hy = y + 15;
            Sdf.discGlow(c, hx, hy, 9, 5, Theme.alpha(0x33FFFFFF, a));
            Head3D.draw(c, Textures.friendSkin(r.uuid()), Textures.friendSkinHeight(r.uuid()), hx, hy, 13f, (float) Math.sin(Gfx.now() / 900.0) * 0.4f, 0.25f, a);
            Gfx.textScaled(c, "FRIEND REQUEST", x + 29, y + 6, 0.6f, Theme.alpha(Theme.GOLD, a), false);
            int more = Friends.incoming.size() - 1;
            if (more > 0) {
                String m = "+" + more + " more";
                Gfx.textScaled(c, m, x + W - 6 - Gfx.font().getWidth(m) * 0.6f, y + 6, 0.6f, Theme.alpha(Theme.DIM, a), false);
            }
            Gfx.text(c, Gfx.fit(r.name(), W - 36), x + 29, y + 13, Theme.alpha(0xFFFFFFFF, a), true);
            Gfx.textScaled(c, "wants to be your friend", x + 29, y + 23, 0.62f, Theme.alpha(Theme.MUTED, a), false);
        }
        // buttons sit in the card's bottom-right corner
        deny.setPosition(x + W - 6 - deny.getWidth(), y + H - 6 - deny.getHeight());
        accept.setPosition(deny.getX() - 4 - accept.getWidth(), deny.getY());
        accept.setAlpha(a);
        deny.setAlpha(a);
    }

    @Override
    protected void appendClickableNarrations(NarrationMessageBuilder builder) {
        Friends.Req r = current();
        if (r != null) builder.put(net.minecraft.client.gui.screen.narration.NarrationPart.TITLE, Text.literal(r.name() + " wants to be your friend"));
    }
}
