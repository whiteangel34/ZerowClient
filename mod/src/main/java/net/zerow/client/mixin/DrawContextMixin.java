package net.zerow.client.mixin;

import com.llamalad7.mixinextras.injector.ModifyExpressionValue;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.ScreenRect;
import net.zerow.client.render.ZerowScissor;
import org.jetbrains.annotations.Nullable;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Unique;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

import java.util.ArrayDeque;

/** Mirrors DrawContext's clip stack so Zerow's SDF shapes are clipped like vanilla elements. */
@Mixin(DrawContext.class)
public abstract class DrawContextMixin implements ZerowScissor {
    @Unique private final ArrayDeque<ScreenRect> zerow$clips = new ArrayDeque<>();

    @ModifyExpressionValue(method = "enableScissor(IIII)V", at = @At(value = "INVOKE",
            target = "Lnet/minecraft/client/gui/DrawContext$ScissorStack;push(Lnet/minecraft/client/gui/ScreenRect;)Lnet/minecraft/client/gui/ScreenRect;"))
    private ScreenRect zerow$push(ScreenRect effective) {
        zerow$clips.push(effective);
        return effective;
    }

    @Inject(method = "disableScissor", at = @At("HEAD"))
    private void zerow$pop(CallbackInfo ci) {
        if (!zerow$clips.isEmpty()) zerow$clips.pop();
    }

    @Override
    public @Nullable ScreenRect zerow$scissor() { return zerow$clips.peek(); }
}
