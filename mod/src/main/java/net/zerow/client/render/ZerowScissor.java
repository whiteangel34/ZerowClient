package net.zerow.client.render;

import net.minecraft.client.gui.ScreenRect;
import org.jetbrains.annotations.Nullable;

/** Implemented on DrawContext by a mixin: the clip rectangle currently in effect, for Zerow's own shapes. */
public interface ZerowScissor {
    @Nullable ScreenRect zerow$scissor();
}
