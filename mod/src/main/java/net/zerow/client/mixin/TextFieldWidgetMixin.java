package net.zerow.client.mixin;

import com.llamalad7.mixinextras.injector.wrapoperation.Operation;
import com.llamalad7.mixinextras.injector.wrapoperation.WrapOperation;
import com.mojang.blaze3d.pipeline.RenderPipeline;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.widget.ClickableWidget;
import net.minecraft.client.gui.widget.TextFieldWidget;
import net.minecraft.text.Text;
import net.minecraft.util.Identifier;
import net.zerow.client.ui.VanillaSkin;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;

/** Zerow glass text fields (only where Minecraft draws a field background at all). */
@Mixin(TextFieldWidget.class)
public abstract class TextFieldWidgetMixin extends ClickableWidget {
    @Shadow private boolean editable;

    TextFieldWidgetMixin(int x, int y, int w, int h, Text message) { super(x, y, w, h, message); }

    @WrapOperation(method = "renderWidget", at = @At(value = "INVOKE",
            target = "Lnet/minecraft/client/gui/DrawContext;drawGuiTexture(Lcom/mojang/blaze3d/pipeline/RenderPipeline;Lnet/minecraft/util/Identifier;IIII)V"))
    private void zerow$field(DrawContext c, RenderPipeline p, Identifier id, int x, int y, int w, int h, Operation<Void> original) {
        if (!VanillaSkin.on()) { original.call(c, p, id, x, y, w, h); return; }
        VanillaSkin.field(c, this, x, y, w, h, editable && this.active, isFocused(), this.alpha);
    }
}
