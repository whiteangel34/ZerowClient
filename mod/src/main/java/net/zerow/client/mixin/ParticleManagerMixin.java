package net.zerow.client.mixin;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.particle.Particle;
import net.minecraft.client.particle.ParticleManager;
import net.minecraft.client.particle.ParticleRenderer;
import net.minecraft.client.particle.ParticleTextureSheet;
import net.minecraft.client.render.Camera;
import net.minecraft.particle.ParticleEffect;
import net.zerow.client.ZerowConfig;
import org.spongepowered.asm.mixin.Final;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.Unique;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

import java.util.Map;

/** Caps the number of live particles and skips spawning particles far away from the camera. */
@Mixin(ParticleManager.class)
public class ParticleManagerMixin {
    @Shadow @Final private Map<ParticleTextureSheet, ParticleRenderer<?>> particles;
    @Unique private int zerow$live;

    @Inject(method = "tick", at = @At("TAIL"))
    private void zerow$count(CallbackInfo ci) {
        int n = 0;
        for (ParticleRenderer<?> r : this.particles.values()) n += r.size();
        this.zerow$live = n;
    }

    @Inject(method = "addParticle(Lnet/minecraft/particle/ParticleEffect;DDDDDD)Lnet/minecraft/client/particle/Particle;", at = @At("HEAD"), cancellable = true)
    private void zerow$limit(ParticleEffect effect, double x, double y, double z, double vx, double vy, double vz, CallbackInfoReturnable<Particle> cir) {
        if (this.zerow$live >= ZerowConfig.INSTANCE.particleLimit) { cir.setReturnValue(null); return; }
        Camera cam = MinecraftClient.getInstance().gameRenderer.getCamera();
        if (cam != null && cam.getCameraPos().squaredDistanceTo(x, y, z) > 64 * 64) { cir.setReturnValue(null); return; }
        this.zerow$live++;
    }
}
