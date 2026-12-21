package net.zerow.client.mixin;

import com.mojang.blaze3d.systems.RenderSystem;
import net.zerow.client.perf.FramePacer;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/** Precise frame pacing instead of Minecraft's coarse frame limiter. */
@Mixin(RenderSystem.class)
public class RenderSystemMixin {
    @Inject(method = "limitDisplayFPS", at = @At("HEAD"), cancellable = true)
    private static void zerow$pace(int fps, CallbackInfo ci) {
        if (FramePacer.limit(fps)) ci.cancel();
    }
}
