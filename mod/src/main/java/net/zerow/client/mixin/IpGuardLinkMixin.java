package net.zerow.client.mixin;

import it.unimi.dsi.fastutil.booleans.BooleanConsumer;
import net.minecraft.client.gui.screen.ConfirmLinkScreen;
import net.minecraft.client.gui.screen.ConfirmScreen;
import net.minecraft.client.gui.widget.MultilineTextWidget;
import net.minecraft.text.Text;
import net.minecraft.util.Formatting;
import net.zerow.client.net.IpGuard;
import org.spongepowered.asm.mixin.Final;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/** IP guard for chat links: a red warning on Minecraft's "open this link?" screen for IP loggers and shorteners. */
@Mixin(ConfirmLinkScreen.class)
public abstract class IpGuardLinkMixin extends ConfirmScreen {
    @Shadow @Final private String link;

    private IpGuardLinkMixin(BooleanConsumer callback, Text title, Text message) {
        super(callback, title, message);
    }

    @Inject(method = "initExtras", at = @At("TAIL"))
    private void zerow$warn(CallbackInfo ci) {
        if (!IpGuard.linksOn()) return;
        String warning = IpGuard.linkWarning(link);
        if (warning == null) return;
        MultilineTextWidget w = new MultilineTextWidget(Text.literal(warning).formatted(Formatting.RED), this.textRenderer);
        w.setMaxWidth(Math.min(360, this.width - 40));
        w.setCentered(true);
        this.layout.add(w);
    }
}
