namespace Loupedeck.OrcaDeckPlugin.Actions
{
    using System;
    using System.Collections.Generic;
    using System.Linq;

    using Loupedeck.OrcaDeckPlugin.Backend;

    public class OrcaBotDeckFolder : PluginDynamicFolder
    {
        private DeckBackendClient _backend;

        public OrcaBotDeckFolder()
        {
            this.DisplayName = "Orca Bot Deck";
            this.GroupName = "Dynamic Folders";
            this.Description = "Drill into Orca Bots, view Needs You items and active workers, and answer decision prompts directly from your MX Keypad";
        }

        public override Boolean Load()
        {
            this._backend = ((OrcaDeckPlugin)this.Plugin).Backend;
            this._backend.ImageUpdated += this.OnImageUpdated;
            this._backend.FolderLayoutChanged += this.OnFolderLayoutChanged;
            this._backend.FolderCloseRequested += this.OnFolderCloseRequested;
            return base.Load();
        }

        public override Boolean Unload()
        {
            if (this._backend != null)
            {
                this._backend.ImageUpdated -= this.OnImageUpdated;
                this._backend.FolderLayoutChanged -= this.OnFolderLayoutChanged;
                this._backend.FolderCloseRequested -= this.OnFolderCloseRequested;
            }

            return base.Unload();
        }

        public override Boolean Activate()
        {
            this._backend?.SendFolderActivate();
            return base.Activate();
        }

        public override Boolean Deactivate()
        {
            this._backend?.SendFolderDeactivate();
            return base.Deactivate();
        }

        public override PluginDynamicFolderNavigation GetNavigationArea(DeviceType _) =>
            PluginDynamicFolderNavigation.None;

        public override String GetButtonDisplayName(PluginImageSize imageSize) =>
            String.Empty;

        public override BitmapImage GetButtonImage(PluginImageSize imageSize) =>
            this._backend?.GetImage("folderBtn", imageSize)
            ?? FallbackSvgs.InfoPlaceholder("BOT DECK", "Open", "#38BDF8", imageSize);

        public override IEnumerable<String> GetButtonPressActionNames(DeviceType deviceType)
        {
            var actions = this._backend?.FolderActions ?? new[] { "exit" };
            return actions.Select(a => this.CreateCommandName(a));
        }

        public override String GetCommandDisplayName(String actionParameter, PluginImageSize imageSize) =>
            String.Empty;

        public override BitmapImage GetCommandImage(String actionParameter, PluginImageSize imageSize) =>
            this._backend?.GetImage($"folder:{actionParameter}", imageSize)
            ?? FallbackSvgs.InfoPlaceholder("ORCA", actionParameter ?? "...", "#64748B", imageSize);

        public override void RunCommand(String actionParameter)
        {
            if (!String.IsNullOrEmpty(actionParameter))
            {
                this._backend?.SendFolderTap(actionParameter);
            }
        }

        private void OnImageUpdated(String key)
        {
            if (key == "folderBtn")
            {
                this.Plugin?.OnActionImageChanged(this.Name, null, false);
            }
            else if (key.StartsWith("folder:", StringComparison.Ordinal))
            {
                this.CommandImageChanged(key.Substring(7));
            }
        }

        private void OnFolderLayoutChanged() =>
            this.ButtonActionNamesChanged();

        private void OnFolderCloseRequested() =>
            this.Close();
    }
}
