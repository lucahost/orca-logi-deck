namespace Loupedeck.OrcaDeckPlugin.Actions
{
    using System;

    using Loupedeck.OrcaDeckPlugin.Backend;

    public class AttentionCommand : PluginDynamicCommand
    {
        private DeckBackendClient _backend;

        public AttentionCommand()
            : base(
                displayName: "Attention",
                description: "Shows panes needing attention; press to jump to the next one",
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
            if (key == "attention")
            {
                this.ActionImageChanged();
            }
        }

        protected override void RunCommand(String actionParameter)
        {
            this._backend?.SendTap("attention");
        }

        protected override String GetCommandDisplayName(String actionParameter, PluginImageSize imageSize) =>
            String.Empty;

        protected override BitmapImage GetCommandImage(String actionParameter, PluginImageSize imageSize) =>
            this._backend?.GetImage("attention", imageSize) ?? FallbackSvgs.InfoPlaceholder("ATTENTION", "Starting...", "#EBCB8B", imageSize);
    }
}
