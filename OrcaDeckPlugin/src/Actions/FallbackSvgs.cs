namespace Loupedeck.OrcaDeckPlugin.Actions
{
    using System;

    using Loupedeck.OrcaDeckPlugin.Backend;

    internal static class FallbackSvgs
    {
        private const String Font = "Helvetica Neue, Helvetica, Arial, sans-serif";

        public static BitmapImage PanePlaceholder(String keyNumber, PluginImageSize imageSize)
        {
            var svg =
                $"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"144\" height=\"144\" viewBox=\"0 0 144 144\">" +
                $"<defs><linearGradient id=\"bg\" x1=\"0\" y1=\"0\" x2=\"0\" y2=\"1\"><stop offset=\"0%\" stop-color=\"#181E2B\"/><stop offset=\"100%\" stop-color=\"#0E121B\"/></linearGradient></defs>" +
                $"<rect width=\"144\" height=\"144\" fill=\"url(#bg)\"/>" +
                $"<rect x=\"2\" y=\"2\" width=\"140\" height=\"140\" rx=\"18\" fill=\"none\" stroke=\"#334155\" stroke-width=\"2\"/>" +
                $"<text x=\"72\" y=\"68\" text-anchor=\"middle\" fill=\"#E2E8F0\" font-family=\"{Font}\" font-size=\"22\" font-weight=\"700\">Slot {keyNumber}</text>" +
                $"<text x=\"72\" y=\"98\" text-anchor=\"middle\" fill=\"#64748B\" font-family=\"{Font}\" font-size=\"14\" font-weight=\"600\">Hold to assign</text>" +
                $"</svg>";
            return Render(svg, imageSize);
        }

        public static BitmapImage OpenPanelCard(PluginImageSize imageSize)
        {
            var svg =
                $"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"144\" height=\"144\" viewBox=\"0 0 144 144\">" +
                $"<defs><linearGradient id=\"bg\" x1=\"0\" y1=\"0\" x2=\"0\" y2=\"1\"><stop offset=\"0%\" stop-color=\"#1E293B\"/><stop offset=\"100%\" stop-color=\"#0F172A\"/></linearGradient></defs>" +
                $"<rect width=\"144\" height=\"144\" fill=\"url(#bg)\"/>" +
                $"<rect x=\"2\" y=\"2\" width=\"140\" height=\"140\" rx=\"18\" fill=\"none\" stroke=\"#38BDF8\" stroke-width=\"2.5\" stroke-opacity=\"0.65\"/>" +
                $"<g fill=\"#38BDF8\" opacity=\"0.9\">" +
                $"<rect x=\"46\" y=\"24\" width=\"14\" height=\"14\" rx=\"3.5\"/>" +
                $"<rect x=\"65\" y=\"24\" width=\"14\" height=\"14\" rx=\"3.5\"/>" +
                $"<rect x=\"84\" y=\"24\" width=\"14\" height=\"14\" rx=\"3.5\"/>" +
                $"<rect x=\"46\" y=\"43\" width=\"14\" height=\"14\" rx=\"3.5\" opacity=\"0.75\"/>" +
                $"<rect x=\"65\" y=\"43\" width=\"14\" height=\"14\" rx=\"3.5\" opacity=\"0.75\"/>" +
                $"<rect x=\"84\" y=\"43\" width=\"14\" height=\"14\" rx=\"3.5\" opacity=\"0.75\"/>" +
                $"<rect x=\"46\" y=\"62\" width=\"14\" height=\"14\" rx=\"3.5\" opacity=\"0.5\"/>" +
                $"<rect x=\"65\" y=\"62\" width=\"14\" height=\"14\" rx=\"3.5\" opacity=\"0.5\"/>" +
                $"<rect x=\"84\" y=\"62\" width=\"14\" height=\"14\" rx=\"3.5\" opacity=\"0.5\"/>" +
                $"</g>" +
                $"<text x=\"72\" y=\"103\" text-anchor=\"middle\" fill=\"#F8FAFC\" font-family=\"{Font}\" font-size=\"17\" font-weight=\"800\" letter-spacing=\"0.6\">ORCA</text>" +
                $"<rect x=\"24\" y=\"112\" width=\"96\" height=\"21\" rx=\"10.5\" fill=\"rgba(56,189,248,0.18)\"/>" +
                $"<text x=\"72\" y=\"127\" text-anchor=\"middle\" fill=\"#7DD3FC\" font-family=\"{Font}\" font-size=\"12\" font-weight=\"700\">PANEL</text>" +
                $"</svg>";
            return Render(svg, imageSize);
        }

        public static BitmapImage InfoPlaceholder(String title, String subtitle, String accent, PluginImageSize imageSize)
        {
            var svg =
                $"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"144\" height=\"144\" viewBox=\"0 0 144 144\">" +
                $"<defs><linearGradient id=\"bg\" x1=\"0\" y1=\"0\" x2=\"0\" y2=\"1\"><stop offset=\"0%\" stop-color=\"#1E2430\"/><stop offset=\"100%\" stop-color=\"#11151E\"/></linearGradient></defs>" +
                $"<rect width=\"144\" height=\"144\" fill=\"url(#bg)\"/>" +
                $"<rect x=\"2\" y=\"2\" width=\"140\" height=\"140\" rx=\"18\" fill=\"none\" stroke=\"{accent}\" stroke-width=\"2.5\" stroke-opacity=\"0.7\"/>" +
                $"<text x=\"72\" y=\"64\" text-anchor=\"middle\" fill=\"#F8FAFC\" font-family=\"{Font}\" font-size=\"18\" font-weight=\"800\" letter-spacing=\"0.6\">{title}</text>" +
                $"<rect x=\"18\" y=\"96\" width=\"108\" height=\"26\" rx=\"13\" fill=\"rgba(255,255,255,0.10)\"/>" +
                $"<text x=\"72\" y=\"114\" text-anchor=\"middle\" fill=\"{accent}\" font-family=\"{Font}\" font-size=\"14\" font-weight=\"700\">{subtitle}</text>" +
                $"</svg>";
            return Render(svg, imageSize);
        }

        private static BitmapImage Render(String svg, PluginImageSize imageSize)
        {
            using var svgImg = BitmapImage.FromSvg(svg);
            return DeckBackendClient.RasterizeFullBleed(svgImg, imageSize);
        }
    }
}
