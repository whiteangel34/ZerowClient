package net.zerow.client.mixin;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.option.InactivityFpsLimiter;
import net.zerow.client.ZerowConfig;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/** Lower FPS while the window is in the background (tabbed out), so the PC cools down. */
@Mixin(InactivityFpsLimiter.class)
public class InactivityFpsLimiterMixin {
    @Inject(method = "update", at = @At("RETURN"), cancellable = true)
    private void zerow$unfocused(CallbackInfoReturnable<Integer> cir) {
        int cap = ZerowConfig.INSTANCE.unfocusedFps;
        if (cap > 0 && !MinecraftClient.getInstance().isWindowFocused()) cir.setReturnValue(Math.min(cir.getReturnValueI(), cap));
    }
}
