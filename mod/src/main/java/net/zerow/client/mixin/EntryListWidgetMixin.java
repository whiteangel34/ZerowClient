package net.zerow.client.mixin;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.widget.ContainerWidget;
import net.minecraft.client.gui.widget.EntryListWidget;
import net.minecraft.text.Text;
import net.zerow.client.ui.VanillaSkin;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/** Zerow lists: see-through glass body, fading separators, rounded selection. */
@Mixin(EntryListWidget.class)
public abstract class EntryListWidgetMixin extends ContainerWidget {
    EntryListWidgetMixin(int x, int y, int w, int h, Text message) { super(x, y, w, h, message); }

    @Inject(method = "drawMenuListBackground", at = @At("HEAD"), cancellable = true)
    private void zerow$body(DrawContext c, CallbackInfo ci) {
        if (!VanillaSkin.on()) return;
        VanillaSkin.listBackground(c, getX(), getY(), getWidth(), getHeight());
        ci.cancel();
    }

    @Inject(method = "drawHeaderAndFooterSeparators", at = @At("HEAD"), cancellable = true)
    private void zerow$lines(DrawContext c, CallbackInfo ci) {
        if (!VanillaSkin.on()) return;
        VanillaSkin.separators(c, getX(), getY(), getWidth(), getBottom());
        ci.cancel();
    }

    @Inject(method = "drawSelectionHighlight", at = @At("HEAD"), cancellable = true)
    private void zerow$selected(DrawContext c, @org.spongepowered.asm.mixin.injection.Coerce net.minecraft.client.gui.widget.Widget entry, int color, CallbackInfo ci) {
        if (!VanillaSkin.on()) return;
        VanillaSkin.selection(c, entry.getX(), entry.getY(), entry.getWidth(), entry.getHeight(), color == -1);
        ci.cancel();
    }
}
