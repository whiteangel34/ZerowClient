package net.zerow.client.mixin;

import com.llamalad7.mixinextras.injector.v2.WrapWithCondition;
import com.llamalad7.mixinextras.injector.wrapoperation.Operation;
import com.llamalad7.mixinextras.injector.wrapoperation.WrapOperation;
import net.minecraft.client.font.TextRenderer;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.Element;
import net.minecraft.client.gui.LogoDrawer;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.client.gui.screen.SplashTextRenderer;
import net.minecraft.client.gui.screen.TitleScreen;
import net.minecraft.client.gui.widget.ClickableWidget;
import net.minecraft.client.gui.widget.PressableTextWidget;
import net.minecraft.text.Text;
import net.zerow.client.ZerowConfig;
import net.zerow.client.render.Sdf;
import net.zerow.client.ui.TitleDesign;
import net.zerow.client.ui.TitleHud;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Unique;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

import java.util.ArrayList;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Map;

/**
 * ZerowClient title screen. Every vanilla button stays (same actions, same keyboard
 * navigation, same Realms notifications); Zerow replaces the background, the Minecraft
 * logo, the splash and the version line, re-skins the buttons and adds the corner widgets.
 */
@Mixin(TitleScreen.class)
public abstract class TitleScreenMixin extends Screen {
    @Unique private TitleHud.ProfileButton zerow$profile;
    @Unique private final List<ClickableWidget> zerow$buttons = new ArrayList<>();
    @Unique private final Map<ClickableWidget, Float> zerow$hover = new IdentityHashMap<>();
    @Unique private ClickableWidget zerow$copyright;
    @Unique private ClickableWidget zerow$music;
    @Unique private ClickableWidget zerow$friends;
    @Unique private boolean zerow$introStarted;

    protected TitleScreenMixin(Text title) { super(title); }

    @Inject(method = "init", at = @At("TAIL"))
    private void zerow$init(CallbackInfo ci) {
        zerow$buttons.clear();
        for (Element e : this.children()) {
            if (e instanceof PressableTextWidget p) zerow$copyright = p;
            else if (e instanceof ClickableWidget w) zerow$buttons.add(w);
        }
        zerow$profile = this.addDrawableChild(new TitleHud.ProfileButton(this.width));
        zerow$friends = this.addDrawableChild(new TitleHud.FriendsButton(this.width, true));
        zerow$music = this.addDrawableChild(new TitleHud.MusicButton());
        // friend requests pop up under the music card with Accept / Deny
        net.zerow.client.ui.RequestPrompt prompt = this.addDrawableChild(new net.zerow.client.ui.RequestPrompt(4, 34));
        this.addDrawableChild(prompt.acceptButton());
        this.addDrawableChild(prompt.denyButton());
    }

    /** Animated Zerow background instead of the panorama (or a darkened panorama if turned off). */
    @WrapOperation(method = "render", at = @At(value = "INVOKE", target = "Lnet/minecraft/client/gui/screen/TitleScreen;renderPanoramaBackground(Lnet/minecraft/client/gui/DrawContext;F)V"))
    private void zerow$background(TitleScreen self, DrawContext context, float delta, Operation<Void> original) {
        zerow$maybeStartIntro();
        if (ZerowConfig.INSTANCE.titleBackground) {
            Sdf.rect(context, 0, 0, this.width, this.height, 0, 0xFF000000, 0xFF000000);
            Sdf.background(context, this.width, this.height, TitleDesign.backgroundAlpha());
        } else {
            original.call(self, context, delta);
            TitleDesign.darkenPanorama(context, this.width, this.height);
        }
        net.zerow.client.render.Fx.backdrop(context, 0);
        net.zerow.client.render.Fx.bloom(0.26f);
    }

    /**
     * The intro starts on the first frame the title screen is really visible (not behind
     * Minecraft's loading overlay). Returning from Options to the same screen does not replay it.
     */
    @Unique
    private void zerow$maybeStartIntro() {
        if (zerow$introStarted || this.client == null || this.client.getOverlay() != null) return;
        zerow$introStarted = true;
        long now = net.zerow.client.ui.Gfx.now();
        TitleDesign.startIntro(now);
        float k = 1f / TitleDesign.introSpeed();
        if (zerow$music != null) net.zerow.client.ui.Motion.enter(zerow$music, now, 650 * k, 650 * k, -60, 0, 1f);
        if (zerow$profile != null) net.zerow.client.ui.Motion.enter(zerow$profile, now, 650 * k, 650 * k, 60, 0, 1f);
        if (zerow$friends != null) net.zerow.client.ui.Motion.enter(zerow$friends, now, 720 * k, 650 * k, 0, -20, 0.6f);
        if (zerow$copyright != null) net.zerow.client.ui.Motion.enter(zerow$copyright, now, 1350 * k, 500 * k, 0, 8, 1f);
    }

    /** Before the widgets: hide the vanilla button art and draw the Zerow design under the real buttons. */
    @Inject(method = "render", at = @At(value = "INVOKE", target = "Lnet/minecraft/client/gui/screen/Screen;render(Lnet/minecraft/client/gui/DrawContext;IIF)V"))
    private void zerow$design(DrawContext context, int mouseX, int mouseY, float deltaTicks, CallbackInfo ci) {
        zerow$maybeStartIntro();
        for (ClickableWidget b : zerow$buttons) b.setAlpha(0f);
        float fade = zerow$profile != null ? zerow$profile.getAlpha() : 1f;
        // keep Mojang's copyright line (and its link to the credits), just quieter
        if (zerow$copyright != null) zerow$copyright.setAlpha(fade * (zerow$copyright.isHovered() ? 0.9f : 0.42f));
        TitleDesign.draw(context, this.width, this.height, zerow$buttons, zerow$hover, fade);
    }

    @WrapWithCondition(method = "render", at = @At(value = "INVOKE", target = "Lnet/minecraft/client/gui/LogoDrawer;draw(Lnet/minecraft/client/gui/DrawContext;IF)V"))
    private boolean zerow$noMinecraftLogo(LogoDrawer drawer, DrawContext context, int width, float alpha) { return false; }

    @WrapWithCondition(method = "render", at = @At(value = "INVOKE", target = "Lnet/minecraft/client/gui/screen/SplashTextRenderer;render(Lnet/minecraft/client/gui/DrawContext;ILnet/minecraft/client/font/TextRenderer;F)V"))
    private boolean zerow$noSplash(SplashTextRenderer splash, DrawContext context, int width, TextRenderer tr, float alpha) { return false; }

    @WrapWithCondition(method = "render", at = @At(value = "INVOKE", target = "Lnet/minecraft/client/gui/DrawContext;drawTextWithShadow(Lnet/minecraft/client/font/TextRenderer;Ljava/lang/String;III)V"))
    private boolean zerow$noVersionLine(DrawContext context, TextRenderer tr, String text, int x, int y, int color) { return false; }

    @Inject(method = "render", at = @At("TAIL"))
    private void zerow$hud(DrawContext context, int mouseX, int mouseY, float deltaTicks, CallbackInfo ci) {
        // follows the title screen's own fade-in (it sets the alpha of every widget)
        TitleHud.render(context, this.width, zerow$profile != null ? zerow$profile.getAlpha() : 1f);
    }
}
