package net.zerow.client.mixin;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.screen.Screen;
import net.zerow.client.ZerowConfig;
import net.zerow.client.render.Sdf;
import net.zerow.client.ui.VanillaSkin;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/** Menus outside a world get the animated Zerow scene instead of the panorama, and a soft darkening. */
@Mixin(Screen.class)
public abstract class ScreenSkinMixin {
    @Shadow protected MinecraftClient client;
    @Shadow public int width;
    @Shadow public int height;

    @Inject(method = "renderPanoramaBackground", at = @At("HEAD"), cancellable = true)
    private void zerow$scene(DrawContext c, float delta, CallbackInfo ci) {
        if (!VanillaSkin.on() || !ZerowConfig.INSTANCE.titleBackground) return;
        Sdf.background(c, width, height, 1f);
        ci.cancel();
    }

    @Inject(method = "renderDarkening(Lnet/minecraft/client/gui/DrawContext;IIII)V", at = @At("HEAD"), cancellable = true)
    private void zerow$darkening(DrawContext c, int x, int y, int w, int h, CallbackInfo ci) {
        if (!VanillaSkin.on()) return;
        VanillaSkin.darkening(c, x, y, w, h, client != null && client.world != null);
        ci.cancel();
    }
}
