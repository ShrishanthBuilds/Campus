import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import 'theme.dart';

/// Canonical public CampusArc URLs and safe external link helper.
class CampusLegalLinks {
  const CampusLegalLinks._();

  static const String homeUrl = 'https://campusarc.netlify.app/';
  static const String privacyUrl = 'https://campusarc.netlify.app/privacy';
  static const String termsUrl = 'https://campusarc.netlify.app/terms';

  /// Opens an `http`/`https` URL in the device's default browser.
  static Future<void> open(
    BuildContext context,
    String rawUrl, {
    String label = 'page',
  }) async {
    final uri = Uri.tryParse(rawUrl);
    if (uri == null || (uri.scheme != 'https' && uri.scheme != 'http')) {
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Invalid $label link.')),
        );
      }
      return;
    }

    try {
      final launched = await launchUrl(
        uri,
        mode: LaunchMode.externalApplication,
      );
      if (!launched && context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('No browser available to open $label.')),
        );
      }
    } catch (_) {
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Could not open $label.')),
        );
      }
    }
  }
}

/// Compact centered links for Privacy Policy and Terms of Service.
class LegalLinksRow extends StatelessWidget {
  const LegalLinksRow({super.key});

  @override
  Widget build(BuildContext context) {
    final muted = CampusColors.mutedText(context);
    final style = Theme.of(context).textTheme.labelSmall?.copyWith(
          color: muted,
          decoration: TextDecoration.underline,
          decorationColor: muted.withValues(alpha: 0.6),
        );

    return Wrap(
      alignment: WrapAlignment.center,
      crossAxisAlignment: WrapCrossAlignment.center,
      spacing: 4,
      children: [
        TextButton(
          style: TextButton.styleFrom(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
            minimumSize: const Size(44, 44),
          ),
          onPressed: () => CampusLegalLinks.open(
            context,
            CampusLegalLinks.privacyUrl,
            label: 'Privacy Policy',
          ),
          child: Text('Privacy Policy', style: style),
        ),
        Text('·', style: TextStyle(color: muted, fontSize: 12)),
        TextButton(
          style: TextButton.styleFrom(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
            minimumSize: const Size(44, 44),
          ),
          onPressed: () => CampusLegalLinks.open(
            context,
            CampusLegalLinks.termsUrl,
            label: 'Terms of Service',
          ),
          child: Text('Terms of Service', style: style),
        ),
      ],
    );
  }
}
