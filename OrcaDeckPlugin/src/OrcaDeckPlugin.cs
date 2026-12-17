namespace Loupedeck.OrcaDeckPlugin
{
    using System;

    using Loupedeck.OrcaDeckPlugin.Backend;

    public class OrcaDeckPlugin : Plugin
    {
        public override Boolean UsesApplicationApiOnly => true;

        public override Boolean HasNoApplication => true;

        internal DeckBackendClient Backend { get; } = new DeckBackendClient();

        public OrcaDeckPlugin()
        {
            PluginLog.Init(this.Log);
            PluginResources.Init(this.Assembly);
        }

        public override void Load()
        {
            PluginLog.Info("Loading Agent Deck for Orca (Logi Actions SDK)");
            this.Backend.Start();
        }

        public override void Unload()
        {
            PluginLog.Info("Unloading Agent Deck for Orca");
            this.Backend.Dispose();
        }
    }
}
