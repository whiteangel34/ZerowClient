package net.zerow.client.mixin;

import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.tooltip.TooltipBackgroundRenderer;
import net.minecraft.util.Identifier;
import net.zerow.client.ui.VanillaSkin;
import org.jetbrains.annotations.Nullable;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/** Glass tooltips; tooltips with their own style (from a resource pack or an item) keep it. */
@Mixin(TooltipBackgroundRenderer.class)
public class TooltipBackgroundRendererMixin {
    @Inject(method = "render", at = @At("HEAD"), cancellable = true)
    private static void zerow$glass(DrawContext c, int x, int y, int w, int h, @Nullable Identifier texture, CallbackInfo ci) {
        if (!VanillaSkin.on() || texture != null) return;
        VanillaSkin.tooltip(c, x, y, w, h);
        ci.cancel();
    }
}
