namespace Loupedeck.OrcaDeckPlugin.Actions
{
    using System;

    internal static class FallbackSvgs
    {
        public static BitmapImage PanePlaceholder(String keyNumber)
        {
            var svg =
                $"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"144\" height=\"144\" viewBox=\"0 0 144 144\">" +
                $"<rect width=\"144\" height=\"144\" fill=\"#0E1014\"/>" +
                $"<rect x=\"6\" y=\"6\" width=\"132\" height=\"132\" rx=\"16\" fill=\"#181C24\" stroke=\"#2C3342\" stroke-width=\"2\"/>" +
                $"<text x=\"20\" y=\"36\" fill=\"#7D889C\" font-family=\"Helvetica, Arial, sans-serif\" font-size=\"18\" font-weight=\"700\">{keyNumber}</text>" +
                $"<text x=\"72\" y=\"82\" text-anchor=\"middle\" fill=\"#D8DEE9\" font-family=\"Helvetica, Arial, sans-serif\" font-size=\"20\" font-weight=\"600\">ORCA</text>" +
                $"<text x=\"72\" y=\"108\" text-anchor=\"middle\" fill=\"#7D889C\" font-family=\"Helvetica, Arial, sans-serif\" font-size=\"14\">Hold to map</text>" +
                $"</svg>";
            return BitmapImage.FromSvg(svg);
        }

        public static BitmapImage InfoPlaceholder(String title, String subtitle, String accent)
        {
            var svg =
                $"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"144\" height=\"144\" viewBox=\"0 0 144 144\">" +
                $"<rect width=\"144\" height=\"144\" fill=\"#0E1014\"/>" +
                $"<rect x=\"6\" y=\"6\" width=\"132\" height=\"132\" rx=\"16\" fill=\"#181C24\" stroke=\"{accent}\" stroke-width=\"2.5\"/>" +
                $"<text x=\"72\" y=\"64\" text-anchor=\"middle\" fill=\"#E5E9F0\" font-family=\"Helvetica, Arial, sans-serif\" font-size=\"18\" font-weight=\"700\">{title}</text>" +
                $"<text x=\"72\" y=\"96\" text-anchor=\"middle\" fill=\"{accent}\" font-family=\"Helvetica, Arial, sans-serif\" font-size=\"16\" font-weight=\"600\">{subtitle}</text>" +
                $"</svg>";
            return BitmapImage.FromSvg(svg);
        }
    }
}
