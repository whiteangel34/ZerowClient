package net.zerow.client.link;

import net.minecraft.client.MinecraftClient;
import net.minecraft.resource.ResourcePackManager;
import net.minecraft.resource.ResourcePackProfile;
import net.zerow.client.ZerowMod;

import java.util.ArrayList;
import java.util.List;

/** Resource packs without restarting: rescan the folder, enable/disable, reload. */
public final class Packs {
    private Packs() {}

    public static ResourcePackManager manager() { return MinecraftClient.getInstance().getResourcePackManager(); }

    /** Rescans resourcepacks/ (new files appear), optionally enables one (by file name) and reloads. */
    public static void reload(String enableFile) {
        MinecraftClient mc = MinecraftClient.getInstance();
        ResourcePackManager rpm = manager();
        rpm.scanPacks();
        List<String> enabled = new ArrayList<>(rpm.getEnabledIds());
        if (enableFile != null && !enableFile.isEmpty()) {
            String id = "file/" + enableFile;
            if (rpm.hasProfile(id) && !enabled.contains(id)) enabled.add(id); // last = highest priority
            else if (!rpm.hasProfile(id)) ZerowMod.LOG.warn("Resource pack {} not found after rescan", id);
        }
        // A changed pack file with the same pack list still needs a reload
        boolean changed = apply(enabled);
        if (!changed) mc.reloadResources();
    }

    public static void setEnabled(String id, boolean on) {
        ResourcePackManager rpm = manager();
        List<String> enabled = new ArrayList<>(rpm.getEnabledIds());
        enabled.remove(id);
        if (on) enabled.add(id);
        apply(enabled);
    }

    /** @return true if the enabled list changed (then the game reloads on its own). */
    private static boolean apply(List<String> ids) {
        MinecraftClient mc = MinecraftClient.getInstance();
        ResourcePackManager rpm = manager();
        List<String> before = new ArrayList<>(rpm.getEnabledIds());
        rpm.setEnabledProfiles(ids);
        mc.options.refreshResourcePacks(rpm); // saves options.txt, reloads if the list changed
        return !before.equals(new ArrayList<>(rpm.getEnabledIds()));
    }

    /** User-selectable packs (built-in required ones are hidden). */
    public static List<ResourcePackProfile> selectable() {
        List<ResourcePackProfile> out = new ArrayList<>();
        for (ResourcePackProfile p : manager().getProfiles()) {
            if (!p.isRequired()) out.add(p);
        }
        return out;
    }
}
