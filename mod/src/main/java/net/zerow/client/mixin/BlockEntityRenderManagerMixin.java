package net.zerow.client.mixin;

import net.minecraft.block.entity.BlockEntity;
import net.minecraft.client.render.block.entity.BlockEntityRenderManager;
import net.minecraft.client.render.block.entity.state.BlockEntityRenderState;
import net.minecraft.client.render.command.ModelCommandRenderer;
import net.zerow.client.perf.Culling;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/** Returning no render state is how vanilla itself skips a block entity (out of range). */
@Mixin(BlockEntityRenderManager.class)
public class BlockEntityRenderManagerMixin {
    @Inject(method = "getRenderState", at = @At("HEAD"), cancellable = true)
    private void zerow$cull(BlockEntity blockEntity, float tickProgress, ModelCommandRenderer.CrumblingOverlayCommand crumbling,
                            CallbackInfoReturnable<BlockEntityRenderState> cir) {
        if (crumbling == null && Culling.cullBlockEntity(blockEntity)) cir.setReturnValue(null);
    }
}
