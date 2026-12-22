package net.zerow.client;

import net.fabricmc.loader.api.entrypoint.PreLaunchEntrypoint;
import net.zerow.client.net.PrivateConnection;

/** Runs before Minecraft starts: the private connection login must be ready for its very first web request. */
public class ZerowPreLaunch implements PreLaunchEntrypoint {
    @Override
    public void onPreLaunch() {
        PrivateConnection.init();
    }
}
