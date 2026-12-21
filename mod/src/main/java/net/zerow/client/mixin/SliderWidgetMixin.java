package net.zerow.client.mixin;

import com.llamalad7.mixinextras.injector.wrapoperation.Operation;
import com.llamalad7.mixinextras.injector.wrapoperation.WrapOperation;
import com.mojang.blaze3d.pipeline.RenderPipeline;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.widget.ClickableWidget;
import net.minecraft.client.gui.widget.SliderWidget;
import net.minecraft.text.Text;
import net.minecraft.util.Identifier;
import net.zerow.client.ui.VanillaSkin;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;

/** Zerow slider: dark glass bar with a filled rail and a white handle. */
@Mixin(SliderWidget.class)
public abstract class SliderWidgetMixin extends ClickableWidget {
    @Shadow protected double value;

    SliderWidgetMixin(int x, int y, int w, int h, Text message) { super(x, y, w, h, message); }

    @WrapOperation(method = "renderWidget", at = @At(value = "INVOKE", ordinal = 0,
            target = "Lnet/minecraft/client/gui/DrawContext;drawGuiTexture(Lcom/mojang/blaze3d/pipeline/RenderPipeline;Lnet/minecraft/util/Identifier;IIIII)V"))
    private void zerow$track(DrawContext c, RenderPipeline p, Identifier id, int x, int y, int w, int h, int color, Operation<Void> original) {
        if (!VanillaSkin.on()) { original.call(c, p, id, x, y, w, h, color); return; }
        VanillaSkin.sliderTrack(c, this, x, y, w, h, value, this.active, isHovered() || isFocused(), this.alpha);
    }

    @WrapOperation(method = "renderWidget", at = @At(value = "INVOKE", ordinal = 1,
            target = "Lnet/minecraft/client/gui/DrawContext;drawGuiTexture(Lcom/mojang/blaze3d/pipeline/RenderPipeline;Lnet/minecraft/util/Identifier;IIIII)V"))
    private void zerow$knob(DrawContext c, RenderPipeline p, Identifier id, int x, int y, int w, int h, int color, Operation<Void> original) {
        if (!VanillaSkin.on()) { original.call(c, p, id, x, y, w, h, color); return; }
        VanillaSkin.sliderKnob(c, this, x, y, w, h, this.active, this.alpha);
    }
}
