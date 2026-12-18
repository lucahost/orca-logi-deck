namespace Loupedeck.OrcaDeckPlugin.Actions
{
    using System;

    using Loupedeck.OrcaDeckPlugin.Backend;

    public class OpenPanelCommand : PluginDynamicCommand
    {
        private DeckBackendClient _backend;

        public OpenPanelCommand()
            : base(
                displayName: "Open Orca Panel",
                description: "Opens or toggles the Agent Deck sidebar panel in Orca",
                groupName: "Controls")
        {
            this.IsWidget = true;
        }

        protected override Boolean OnLoad()
        {
            this._backend = ((OrcaDeckPlugin)this.Plugin).Backend;
            return base.OnLoad();
        }

        protected override void RunCommand(String actionParameter)
        {
            this._backend?.SendTap("openPanel");
        }

        protected override String GetCommandDisplayName(String actionParameter, PluginImageSize imageSize) =>
            String.Empty;

        protected override BitmapImage GetCommandImage(String actionParameter, PluginImageSize imageSize) =>
            FallbackSvgs.OpenPanelCard(imageSize);
    }
}
