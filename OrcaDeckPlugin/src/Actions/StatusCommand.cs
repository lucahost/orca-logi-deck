namespace Loupedeck.OrcaDeckPlugin.Actions
{
    using System;

    using Loupedeck.OrcaDeckPlugin.Backend;

    public class StatusCommand : PluginDynamicCommand
    {
        private DeckBackendClient _backend;

        public StatusCommand()
            : base(
                displayName: "Status",
                description: "Shows Orca Agent Deck connection health; press to refresh",
                groupName: "Overview")
        {
            this.IsWidget = true;
        }

        protected override Boolean OnLoad()
        {
            this._backend = ((OrcaDeckPlugin)this.Plugin).Backend;
            this._backend.ImageUpdated += this.OnBackendImageUpdated;
            return base.OnLoad();
        }

        protected override Boolean OnUnload()
        {
            if (this._backend != null)
            {
                this._backend.ImageUpdated -= this.OnBackendImageUpdated;
            }

            return base.OnUnload();
        }

        private void OnBackendImageUpdated(String key)
        {
            if (key == "status")
            {
                this.ActionImageChanged();
            }
        }

        protected override void RunCommand(String actionParameter)
        {
            this._backend?.SendTap("status");
        }

        protected override String GetCommandDisplayName(String actionParameter, PluginImageSize imageSize) =>
            String.Empty;

        protected override BitmapImage GetCommandImage(String actionParameter, PluginImageSize imageSize) =>
            this._backend?.GetImage("status", imageSize) ?? FallbackSvgs.InfoPlaceholder("STATUS", "Starting...", "#88C0D0", imageSize);
    }
}
