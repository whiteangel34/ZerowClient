package net.zerow.client.mixin;

import com.llamalad7.mixinextras.injector.wrapoperation.Operation;
import com.llamalad7.mixinextras.injector.wrapoperation.WrapOperation;
import com.mojang.blaze3d.pipeline.RenderPipeline;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.widget.CheckboxWidget;
import net.minecraft.client.gui.widget.ClickableWidget;
import net.minecraft.text.Text;
import net.minecraft.util.Identifier;
import net.zerow.client.ui.VanillaSkin;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;

/** Zerow checkboxes. */
@Mixin(CheckboxWidget.class)
public abstract class CheckboxWidgetMixin extends ClickableWidget {
    @Shadow private boolean checked;

    CheckboxWidgetMixin(int x, int y, int w, int h, Text message) { super(x, y, w, h, message); }

    @WrapOperation(method = "renderWidget", at = @At(value = "INVOKE",
            target = "Lnet/minecraft/client/gui/DrawContext;drawGuiTexture(Lcom/mojang/blaze3d/pipeline/RenderPipeline;Lnet/minecraft/util/Identifier;IIIII)V"))
    private void zerow$box(DrawContext c, RenderPipeline p, Identifier id, int x, int y, int w, int h, int color, Operation<Void> original) {
        if (!VanillaSkin.on()) { original.call(c, p, id, x, y, w, h, color); return; }
        VanillaSkin.checkbox(c, this, x, y, w, checked, isHovered() || isFocused(), this.alpha);
    }
}
