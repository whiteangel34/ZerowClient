package net.zerow.client.mixin;

import com.mojang.blaze3d.shaders.ShaderType;
import net.minecraft.client.gl.ShaderLoader;
import net.minecraft.util.Identifier;
import net.zerow.client.render.Sdf;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/** Serves zerow:* shader sources from the mod jar (no resource pack / Fabric API needed). */
@Mixin(ShaderLoader.class)
public class ShaderLoaderMixin {
    @Inject(method = "getSource", at = @At("HEAD"), cancellable = true)
    private void zerow$source(Identifier id, ShaderType type, CallbackInfoReturnable<String> cir) {
        if ("zerow".equals(id.getNamespace())) cir.setReturnValue(Sdf.source(id, type));
    }
}
