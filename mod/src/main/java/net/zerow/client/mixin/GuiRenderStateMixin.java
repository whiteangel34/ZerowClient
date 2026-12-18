package net.zerow.client.mixin;

import net.minecraft.client.gui.render.state.GuiRenderState;
import net.zerow.client.render.Fx;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/** Notes that this frame has a blur layer, so frosted glass drawn above it has a backdrop. */
@Mixin(GuiRenderState.class)
public class GuiRenderStateMixin {
    @Inject(method = "applyBlur", at = @At("HEAD"))
    private void zerow$blur(CallbackInfo ci) {
        Fx.onBlurRequested();
    }
}
