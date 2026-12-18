namespace Loupedeck.OrcaDeckPlugin.Actions
{
    using System;

    using Loupedeck.OrcaDeckPlugin.Backend;

    public class ThemeCommand : PluginDynamicCommand
    {
        private DeckBackendClient _backend;

        public ThemeCommand()
            : base()
        {
            this.IsWidget = true;
            this.AddParameter("cycle", "Cycle Key Theme", "Controls");
            this.AddParameter("contrast", "Toggle High Contrast", "Controls");
        }

        protected override Boolean OnLoad()
        {
            this._backend = ((OrcaDeckPlugin)this.Plugin).Backend;
            this._backend.AppearanceUpdated += this.OnAppearanceUpdated;
            return base.OnLoad();
        }

        protected override Boolean OnUnload()
        {
            if (this._backend != null)
            {
                this._backend.AppearanceUpdated -= this.OnAppearanceUpdated;
            }

            return base.OnUnload();
        }

        private void OnAppearanceUpdated()
        {
            this.ActionImageChanged("cycle");
            this.ActionImageChanged("contrast");
        }

        protected override void RunCommand(String actionParameter)
        {
            if (actionParameter == "cycle")
            {
                this._backend?.SendCycleTheme();
            }
            else if (actionParameter == "contrast")
            {
                this._backend?.SendToggleHighContrast();
            }
        }

        protected override String GetCommandDisplayName(String actionParameter, PluginImageSize imageSize) =>
            String.Empty;

        protected override BitmapImage GetCommandImage(String actionParameter, PluginImageSize imageSize)
        {
            if (actionParameter == "contrast")
            {
                var on = this._backend?.HighContrast == true;
                return FallbackSvgs.InfoPlaceholder("CONTRAST", on ? "High" : "Normal", on ? "#34D399" : "#94A3B8", imageSize);
            }

            var theme = this._backend?.KeyTheme ?? "graphite";
            var label = Char.ToUpperInvariant(theme[0]) + theme.Substring(1);
            var accent = theme switch
            {
                "jewel" => "#C084FC",
                "classic" => "#38BDF8",
                _ => "#94A3B8",
            };
            return FallbackSvgs.InfoPlaceholder("THEME", label, accent, imageSize);
        }
    }
}
