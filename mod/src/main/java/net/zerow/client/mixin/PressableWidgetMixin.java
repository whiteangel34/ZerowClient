package net.zerow.client.mixin;

import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.widget.ClickableWidget;
import net.minecraft.client.gui.widget.PressableWidget;
import net.minecraft.text.Text;
import net.zerow.client.ui.VanillaSkin;
import org.jetbrains.annotations.Nullable;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

import java.util.function.Supplier;

/** Zerow glass face for every Minecraft button (and cycling buttons); Minecraft still draws the label. */
@Mixin(PressableWidget.class)
public abstract class PressableWidgetMixin extends ClickableWidget {
    @Shadow @Nullable private Supplier<Boolean> focusOverride;

    PressableWidgetMixin(int x, int y, int w, int h, Text message) { super(x, y, w, h, message); }

    @Inject(method = "drawButton", at = @At("HEAD"), cancellable = true)
    private void zerow$skin(DrawContext c, CallbackInfo ci) {
        if (!VanillaSkin.on()) return;
        boolean hot = focusOverride != null ? focusOverride.get() : isSelected();
        VanillaSkin.button(c, this, getX(), getY(), getWidth(), getHeight(), this.active, hot, this.alpha);
        ci.cancel();
    }
}
