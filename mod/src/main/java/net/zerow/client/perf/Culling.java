package net.zerow.client.perf;

import it.unimi.dsi.fastutil.longs.Long2LongOpenHashMap;
import net.minecraft.block.entity.BeaconBlockEntity;
import net.minecraft.block.entity.BlockEntity;
import net.minecraft.block.entity.EndGatewayBlockEntity;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.world.ClientWorld;
import net.minecraft.entity.Entity;
import net.minecraft.entity.boss.dragon.EnderDragonEntity;
import net.minecraft.entity.decoration.DisplayEntity;
import net.minecraft.entity.player.PlayerEntity;
import net.minecraft.util.math.BlockPos;
import net.minecraft.util.math.Box;
import net.minecraft.util.math.MathHelper;
import net.minecraft.util.math.Vec3d;
import net.zerow.client.ZerowConfig;

/**
 * Zerow's own culling. Vanilla already skips things outside the view frustum; this also
 * skips non-player entities and block entities (chests, signs, banners, ...) that are
 * hidden behind solid blocks, or further away than the player's chosen distance.
 *
 * Occlusion: rays from the eye to a few points of the target walk the block grid (3D DDA)
 * and stop at the first opaque full cube. Results are cached for a few frames per target,
 * and everything close to the camera is always drawn, so nothing visibly pops in.
 */
public final class Culling {
    private Culling() {}

    private static final int RECHECK_FRAMES = 4;
    private static final double ALWAYS_DRAW = 8.0;

    // key -> (frame << 1) | visible
    private static final Long2LongOpenHashMap cache = new Long2LongOpenHashMap();
    private static long frame;
    private static int culled, culledReported;
    private static long secondStart;
    private static final BlockPos.Mutable mpos = new BlockPos.Mutable();

    /** Once per frame (render thread). */
    public static void frame() {
        frame++;
        long now = System.nanoTime();
        if (now - secondStart > 1_000_000_000L) {
            secondStart = now;
            culledReported = culled / Math.max(1, (int) Math.min(frame, 60));
            culled = 0;
        }
        if ((frame & 1023) == 0) cache.clear(); // forget unloaded things now and then
    }

    /** Average number of things skipped per frame over the last second. */
    public static int culledLastSecond() { return culledReported; }

    // ------------------------------------------------------------------ entities
    public static boolean cullEntity(Entity e, double camX, double camY, double camZ) {
        ZerowConfig cfg = ZerowConfig.INSTANCE;
        MinecraftClient mc = MinecraftClient.getInstance();
        if (e instanceof PlayerEntity || e instanceof DisplayEntity || e instanceof EnderDragonEntity || e.isGlowing()) return false;
        if (e == mc.getCameraEntity() || (mc.player != null && (e.hasPassenger(mc.player) || mc.player.hasPassenger(e)))) return false;
        Box box = e.getBoundingBox();
        if (box.getAverageSideLength() > 4) return false; // huge mobs: never

        double d2 = e.squaredDistanceTo(camX, camY, camZ);
        if (d2 > (double) cfg.entityDistance * cfg.entityDistance) { culled++; return true; }
        if (!cfg.occlusionCulling || d2 < ALWAYS_DRAW * ALWAYS_DRAW) return false;

        long key = e.getId();
        if (!visibleCached(key, mc.world, camX, camY, camZ, box.minX, box.minY, box.minZ, box.maxX, box.maxY, box.maxZ)) { culled++; return true; }
        return false;
    }

    // ------------------------------------------------------------------ block entities
    public static boolean cullBlockEntity(BlockEntity be) {
        ZerowConfig cfg = ZerowConfig.INSTANCE;
        MinecraftClient mc = MinecraftClient.getInstance();
        if (mc.world == null || be.getWorld() != mc.world) return false;
        if (be instanceof BeaconBlockEntity || be instanceof EndGatewayBlockEntity) return false; // beams are seen from far
        Vec3d cam = mc.gameRenderer.getCamera().getCameraPos();
        BlockPos p = be.getPos();
        double dx = p.getX() + 0.5 - cam.x, dy = p.getY() + 0.5 - cam.y, dz = p.getZ() + 0.5 - cam.z;
        double d2 = dx * dx + dy * dy + dz * dz;
        if (d2 > (double) cfg.blockEntityDistance * cfg.blockEntityDistance) { culled++; return true; }
        if (!cfg.occlusionCulling || d2 < ALWAYS_DRAW * ALWAYS_DRAW) return false;

        long key = p.asLong() ^ 0x5DEECE66DL << 32; // separate key space from entity ids
        int x = p.getX(), y = p.getY(), z = p.getZ();
        if (!visibleCached(key, mc.world, cam.x, cam.y, cam.z, x, y, z, x + 1, y + 1, z + 1)) { culled++; return true; }
        return false;
    }

    // ------------------------------------------------------------------ occlusion
    private static boolean visibleCached(long key, ClientWorld world, double cx, double cy, double cz,
                                         double x0, double y0, double z0, double x1, double y1, double z1) {
        long v = cache.getOrDefault(key, -1L);
        if (v >= 0) {
            long at = v >>> 1;
            // stagger rechecks by key so not everything is traced in the same frame
            if (frame - at < RECHECK_FRAMES + (key & 1)) return (v & 1) == 1;
        }
        boolean vis = traceVisible(world, cx, cy, cz, x0, y0, z0, x1, y1, z1);
        cache.put(key, (frame << 1) | (vis ? 1 : 0));
        return vis;
    }

    private static boolean traceVisible(ClientWorld world, double cx, double cy, double cz,
                                        double minX, double minY, double minZ, double maxX, double maxY, double maxZ) {
        // If the camera itself is inside a solid block (spectator), don't try.
        if (opaque(world, MathHelper.floor(cx), MathHelper.floor(cy), MathHelper.floor(cz))) return true;
        double mx = (minX + maxX) / 2, my = (minY + maxY) / 2, mz = (minZ + maxZ) / 2;
        // sideways vector (perpendicular to the view direction, horizontal)
        double vx = mx - cx, vz = mz - cz;
        double len = Math.sqrt(vx * vx + vz * vz);
        double sx = len > 1e-4 ? -vz / len : 1, sz = len > 1e-4 ? vx / len : 0;
        double hw = Math.max(maxX - minX, maxZ - minZ) / 2 * 0.95;
        // centre, top, both sides, bottom - stops at the first point that can be seen (no allocations)
        return clear(world, cx, cy, cz, mx, my, mz)
                || clear(world, cx, cy, cz, mx, maxY - 0.05, mz)
                || clear(world, cx, cy, cz, mx + sx * hw, my, mz + sz * hw)
                || clear(world, cx, cy, cz, mx - sx * hw, my, mz - sz * hw)
                || clear(world, cx, cy, cz, mx, minY + 0.05, mz);
    }

    /** Amanatides-Woo voxel walk from (x0,y0,z0) to (x1,y1,z1); false if an opaque cube is in between. */
    private static boolean clear(ClientWorld w, double x0, double y0, double z0, double x1, double y1, double z1) {
        int x = MathHelper.floor(x0), y = MathHelper.floor(y0), z = MathHelper.floor(z0);
        int ex = MathHelper.floor(x1), ey = MathHelper.floor(y1), ez = MathHelper.floor(z1);
        double dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
        int stepX = dx > 0 ? 1 : -1, stepY = dy > 0 ? 1 : -1, stepZ = dz > 0 ? 1 : -1;
        double tdx = dx == 0 ? Double.MAX_VALUE : Math.abs(1 / dx);
        double tdy = dy == 0 ? Double.MAX_VALUE : Math.abs(1 / dy);
        double tdz = dz == 0 ? Double.MAX_VALUE : Math.abs(1 / dz);
        double tmx = dx == 0 ? Double.MAX_VALUE : ((dx > 0 ? (x + 1 - x0) : (x0 - x)) * tdx);
        double tmy = dy == 0 ? Double.MAX_VALUE : ((dy > 0 ? (y + 1 - y0) : (y0 - y)) * tdy);
        double tmz = dz == 0 ? Double.MAX_VALUE : ((dz > 0 ? (z + 1 - z0) : (z0 - z)) * tdz);
        int max = Math.abs(ex - x) + Math.abs(ey - y) + Math.abs(ez - z) + 2;
        for (int i = 0; i < max; i++) {
            if (tmx < tmy && tmx < tmz) { x += stepX; tmx += tdx; }
            else if (tmy < tmz) { y += stepY; tmy += tdy; }
            else { z += stepZ; tmz += tdz; }
            if (x == ex && y == ey && z == ez) return true; // reached the target's own cell
            if (opaque(w, x, y, z)) return false;
        }
        return true;
    }

    private static boolean opaque(ClientWorld w, int x, int y, int z) {
        mpos.set(x, y, z);
        return w.getBlockState(mpos).isOpaqueFullCube();
    }
}
