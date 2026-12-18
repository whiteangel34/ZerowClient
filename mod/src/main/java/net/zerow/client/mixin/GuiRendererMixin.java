package net.zerow.client.mixin;

import com.llamalad7.mixinextras.injector.wrapoperation.Operation;
import com.llamalad7.mixinextras.injector.wrapoperation.WrapOperation;
import com.mojang.blaze3d.buffers.GpuBufferSlice;
import net.minecraft.client.gui.render.GuiRenderer;
import net.minecraft.client.render.GameRenderer;
import net.zerow.client.render.Fx;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/** Zerow's dual-Kawase blur and backdrop in place of the menu blur; bloom after the GUI. */
@Mixin(GuiRenderer.class)
public class GuiRendererMixin {
    @WrapOperation(method = "renderPreparedDraws", at = @At(value = "INVOKE", target = "Lnet/minecraft/client/render/GameRenderer;renderBlur()V"))
    private void zerow$blur(GameRenderer renderer, Operation<Void> original) {
        if (!Fx.blur()) original.call(renderer);
    }

    @Inject(method = "render(Lcom/mojang/blaze3d/buffers/GpuBufferSlice;)V", at = @At("TAIL"))
    private void zerow$afterGui(GpuBufferSlice fog, CallbackInfo ci) {
        Fx.afterGui();
    }
}
