package net.zerow.client.mixin;

import com.llamalad7.mixinextras.injector.wrapoperation.Operation;
import com.llamalad7.mixinextras.injector.wrapoperation.WrapOperation;
import com.mojang.blaze3d.pipeline.RenderPipeline;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.widget.ClickableWidget;
import net.minecraft.client.gui.widget.TabButtonWidget;
import net.minecraft.text.Text;
import net.minecraft.util.Identifier;
import net.zerow.client.ui.VanillaSkin;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/** Zerow tabs (Create World and other tabbed screens). */
@Mixin(TabButtonWidget.class)
public abstract class TabButtonWidgetMixin extends ClickableWidget {
    @Shadow public abstract boolean isCurrentTab();

    TabButtonWidgetMixin(int x, int y, int w, int h, Text message) { super(x, y, w, h, message); }

    @WrapOperation(method = "renderWidget", at = @At(value = "INVOKE",
            target = "Lnet/minecraft/client/gui/DrawContext;drawGuiTexture(Lcom/mojang/blaze3d/pipeline/RenderPipeline;Lnet/minecraft/util/Identifier;IIII)V"))
    private void zerow$tab(DrawContext c, RenderPipeline p, Identifier id, int x, int y, int w, int h, Operation<Void> original) {
        if (!VanillaSkin.on()) { original.call(c, p, id, x, y, w, h); return; }
        VanillaSkin.tab(c, this, x, y, w, h, isCurrentTab(), isHovered() || isFocused(), this.alpha);
    }

    @Inject(method = "renderBackgroundTexture", at = @At("HEAD"), cancellable = true)
    private void zerow$tabFill(DrawContext c, int left, int top, int right, int bottom, CallbackInfo ci) {
        if (VanillaSkin.on()) ci.cancel();
    }
}
