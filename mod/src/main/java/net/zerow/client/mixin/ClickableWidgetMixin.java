package net.zerow.client.mixin;

import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.widget.ClickableWidget;
import net.zerow.client.ui.Motion;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.Unique;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/** Lets Zerow's motion system animate any widget's entrance (picture only; input stays put). */
@Mixin(ClickableWidget.class)
public abstract class ClickableWidgetMixin {
    @Shadow protected float alpha;
    @Unique private float zerow$savedAlpha = Float.NaN;

    @Inject(method = "render", at = @At("HEAD"))
    private void zerow$motionBegin(DrawContext context, int mouseX, int mouseY, float deltaTicks, CallbackInfo ci) {
        if (this instanceof net.zerow.client.ui.SmoothScroll s) s.zerow$stepScroll();
        zerow$savedAlpha = Motion.begin((ClickableWidget) (Object) this, context, this.alpha);
    }

    @Inject(method = "render", at = @At("RETURN"))
    private void zerow$motionEnd(DrawContext context, int mouseX, int mouseY, float deltaTicks, CallbackInfo ci) {
        Motion.end((ClickableWidget) (Object) this, context, zerow$savedAlpha);
        zerow$savedAlpha = Float.NaN;
    }
}
