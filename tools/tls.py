"""The TLS context for every HTTPS request the tools make.

python.org builds of Python on macOS ship without system certificates, so certifi's are used when installed.
"""

import ssl

try:
    import certifi

    SSL_CONTEXT = ssl.create_default_context(cafile=certifi.where())
except ImportError:
    SSL_CONTEXT = ssl.create_default_context()
