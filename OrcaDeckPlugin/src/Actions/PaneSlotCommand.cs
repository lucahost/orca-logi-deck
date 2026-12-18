namespace Loupedeck.OrcaDeckPlugin.Actions
{
    using System;

    using Loupedeck.OrcaDeckPlugin.Backend;

    public class PaneSlotCommand : PluginDynamicCommand
    {
        private const Int32 KeyCount = 9;
        private DeckBackendClient _backend;

        public PaneSlotCommand()
            : base()
        {
            this.IsWidget = true;
            for (var i = 1; i <= KeyCount; i++)
            {
                var param = i.ToString();
                this.AddParameter(param, $"Pane {i}", "Pane Keys");
            }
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
            if (key.StartsWith("pane:", StringComparison.Ordinal))
            {
                this.ActionImageChanged(key.Substring(5));
            }
        }

        protected override Boolean ProcessButtonEvent2(String actionParameter, DeviceButtonEvent2 buttonEvent)
        {
            if (String.IsNullOrEmpty(actionParameter) || this._backend == null)
            {
                return false;
            }

            var key = $"pane:{actionParameter}";
            switch (buttonEvent.EventType)
            {
                case DeviceButtonEventType.Press:
                    this._backend.SendKeyDown(key);
                    return true;
                case DeviceButtonEventType.LongPress:
                    this._backend.SendKeyHold(key);
                    return true;
                case DeviceButtonEventType.RepeatPress:
                    return true;
                case DeviceButtonEventType.Release:
                    this._backend.SendKeyUp(key);
                    return true;
                default:
                    return false;
            }
        }

        protected override void RunCommand(String actionParameter)
        {
            if (!String.IsNullOrEmpty(actionParameter))
            {
                this._backend?.SendTap($"pane:{actionParameter}");
            }
        }

        protected override String GetCommandDisplayName(String actionParameter, PluginImageSize imageSize) =>
            String.Empty;

        protected override BitmapImage GetCommandImage(String actionParameter, PluginImageSize imageSize)
        {
            var key = $"pane:{actionParameter}";
            return this._backend?.GetImage(key, imageSize) ?? FallbackSvgs.PanePlaceholder(actionParameter ?? "?", imageSize);
        }
    }
}
