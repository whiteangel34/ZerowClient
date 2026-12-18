package net.zerow.client.mixin;

import net.minecraft.client.MinecraftClient;
import net.zerow.client.ZerowMod;
import net.zerow.client.perf.Culling;
import net.zerow.client.perf.Stats;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(MinecraftClient.class)
public class MinecraftClientMixin {
    @Inject(method = "render", at = @At("HEAD"))
    private void zerow$frame(boolean tick, CallbackInfo ci) {
        Stats.frame();
        Culling.frame();
    }

    @Inject(method = "tick", at = @At("TAIL"))
    private void zerow$tick(CallbackInfo ci) {
        ZerowMod.tick();
    }
}
