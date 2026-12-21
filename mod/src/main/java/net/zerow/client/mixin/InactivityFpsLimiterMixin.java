package net.zerow.client.mixin;

import com.llamalad7.mixinextras.injector.ModifyReturnValue;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.option.InactivityFpsLimiter;
import net.zerow.client.ZerowConfig;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;

/** Menus outside a world run at the monitor's refresh rate (within your FPS cap) instead of a fixed 60. */
@Mixin(InactivityFpsLimiter.class)
public abstract class InactivityFpsLimiterMixin {
    @Shadow private int maxFps;
    @Shadow public abstract InactivityFpsLimiter.LimitReason getLimitReason();

    @ModifyReturnValue(method = "update", at = @At("RETURN"))
    private int zerow$menuRate(int fps) {
        if (!ZerowConfig.INSTANCE.smoothMenus || getLimitReason() != InactivityFpsLimiter.LimitReason.OUT_OF_LEVEL_MENU) return fps;
        int hz;
        try {
            hz = MinecraftClient.getInstance().getWindow().getRefreshRate();
        } catch (RuntimeException e) {
            return fps;
        }
        if (hz < 60) return fps;
        return Math.min(Math.min(hz, 240), maxFps);
    }
}
