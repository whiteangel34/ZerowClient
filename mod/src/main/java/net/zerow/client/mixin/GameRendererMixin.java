package net.zerow.client.mixin;

import net.minecraft.client.render.GameRenderer;
import net.minecraft.client.render.RenderTickCounter;
import net.zerow.client.render.Fx;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/** Frame start for Zerow's GPU effects (targets sized before any GUI is extracted). */
@Mixin(GameRenderer.class)
public class GameRendererMixin {
    @Inject(method = "render", at = @At("HEAD"))
    private void zerow$frame(RenderTickCounter tickCounter, boolean tick, CallbackInfo ci) {
        Fx.beginFrame();
    }
}
