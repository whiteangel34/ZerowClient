package net.zerow.client.mixin;

import com.llamalad7.mixinextras.injector.wrapoperation.Operation;
import com.llamalad7.mixinextras.injector.wrapoperation.WrapOperation;
import net.minecraft.client.gui.widget.ScrollableWidget;
import net.minecraft.util.Util;
import net.minecraft.util.math.MathHelper;
import net.zerow.client.ZerowConfig;
import net.zerow.client.ui.SmoothScroll;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.Unique;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * Smooth scrolling for every Minecraft list and scroll box (options, worlds, servers, packs...):
 * the mouse wheel sets a target and the list glides there instead of jumping. Dragging the
 * scrollbar or any other direct change still applies at once.
 */
@Mixin(ScrollableWidget.class)
public abstract class ScrollableWidgetMixin implements SmoothScroll {
    @Shadow public abstract double getScrollY();
    @Shadow public abstract void setScrollY(double scrollY);
    @Shadow public abstract int getMaxScrollY();

    @Shadow private boolean scrollbarDragged;

    @com.llamalad7.mixinextras.injector.wrapoperation.WrapOperation(method = "drawScrollbar", at = @At(value = "INVOKE", ordinal = 0,
            target = "Lnet/minecraft/client/gui/DrawContext;drawGuiTexture(Lcom/mojang/blaze3d/pipeline/RenderPipeline;Lnet/minecraft/util/Identifier;IIII)V"))
    private void zerow$track(net.minecraft.client.gui.DrawContext c, com.mojang.blaze3d.pipeline.RenderPipeline p, net.minecraft.util.Identifier id,
                             int x, int y, int w, int h, Operation<Void> original) {
        if (!net.zerow.client.ui.VanillaSkin.on()) original.call(c, p, id, x, y, w, h);
    }

    @com.llamalad7.mixinextras.injector.wrapoperation.WrapOperation(method = "drawScrollbar", at = @At(value = "INVOKE", ordinal = 1,
            target = "Lnet/minecraft/client/gui/DrawContext;drawGuiTexture(Lcom/mojang/blaze3d/pipeline/RenderPipeline;Lnet/minecraft/util/Identifier;IIII)V"))
    private void zerow$thumb(net.minecraft.client.gui.DrawContext c, com.mojang.blaze3d.pipeline.RenderPipeline p, net.minecraft.util.Identifier id,
                             int x, int y, int w, int h, Operation<Void> original) {
        if (!net.zerow.client.ui.VanillaSkin.on()) { original.call(c, p, id, x, y, w, h); return; }
        ScrollableWidget self = (ScrollableWidget) (Object) this;
        net.zerow.client.ui.VanillaSkin.scrollbar(c, x, self.getY(), self.getHeight(), y, h, scrollbarDragged);
    }

    @Unique private double zerow$target = Double.NaN;
    @Unique private boolean zerow$stepping;
    @Unique private long zerow$last;

    @WrapOperation(method = "mouseScrolled", at = @At(value = "INVOKE", target = "Lnet/minecraft/client/gui/widget/ScrollableWidget;setScrollY(D)V"))
    private void zerow$wheel(ScrollableWidget self, double scrollY, Operation<Void> original) {
        if (!ZerowConfig.INSTANCE.smoothScroll) { original.call(self, scrollY); return; }
        double step = scrollY - getScrollY();
        double from = Double.isNaN(zerow$target) ? getScrollY() : zerow$target;
        zerow$target = MathHelper.clamp(from + step, 0.0, getMaxScrollY());
        if (Double.isNaN(zerow$target)) original.call(self, scrollY);
        zerow$last = Util.getMeasuringTimeNano();
    }

    @Inject(method = "setScrollY", at = @At("HEAD"))
    private void zerow$direct(double scrollY, CallbackInfo ci) {
        if (!zerow$stepping) zerow$target = Double.NaN;   // scrollbar drags, keyboard focus, resets: no easing
    }

    @Override
    public void zerow$stepScroll() {
        if (Double.isNaN(zerow$target)) return;
        long now = Util.getMeasuringTimeNano();
        double dt = MathHelper.clamp((now - zerow$last) / 1.0e9, 0.0, 0.1);
        zerow$last = now;
        double target = MathHelper.clamp(zerow$target, 0.0, getMaxScrollY());
        double cur = getScrollY();
        double next = cur + (target - cur) * (1.0 - Math.exp(-dt * 16.0));
        if (Math.abs(target - next) < 0.35) next = target;
        zerow$stepping = true;
        try {
            setScrollY(next);
        } finally {
            zerow$stepping = false;
        }
        if (next == target) zerow$target = Double.NaN;
    }
}
