package net.zerow.client.mixin;

import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.screen.GameMenuScreen;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.text.Text;
import net.zerow.client.ui.PauseMenu;
import org.spongepowered.asm.mixin.Final;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.Unique;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(GameMenuScreen.class)
public abstract class GameMenuScreenMixin extends Screen {
    @Shadow @Final private boolean showMenu;
    @Unique private PauseMenu zerow$menu;

    protected GameMenuScreenMixin(Text title) { super(title); }

    @Inject(method = "init", at = @At("TAIL"))
    private void zerow$init(CallbackInfo ci) {
        // showMenu is false for F3+Esc (pause without menu): leave that alone
        zerow$menu = showMenu ? new PauseMenu((GameMenuScreen) (Object) this) : null;
        if (zerow$menu != null) zerow$menu.init();
    }

    /** Before the widgets: our glass panel goes under the (re-skinned) buttons. */
    @Inject(method = "render", at = @At("HEAD"))
    private void zerow$render(DrawContext context, int mouseX, int mouseY, float deltaTicks, CallbackInfo ci) {
        if (zerow$menu != null) zerow$menu.renderBackground(context, mouseX, mouseY);
    }

    @Override
    public void removed() {
        super.removed();
        if (zerow$menu != null) zerow$menu.removed();
    }
}
