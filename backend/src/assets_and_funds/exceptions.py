"""Own exception hierarchy, mapped to the connection states.

Messages never carry secrets, amounts or personal data.
"""


class AafError(Exception):
    """Base of every expected failure."""


class ReauthRequired(AafError):  # noqa: N818 - named after the connection state it causes
    """The provider needs the user again (2FA or expired consent): ``needs-reauth``."""


class ProviderUnavailable(AafError):  # noqa: N818
    """The provider did not answer or changed its format: ``degraded`` or ``error``."""


class ParseError(AafError):
    """A file or response did not have the expected shape."""


class SecretsError(AafError):
    """The master key is missing or wrong, or a stored secret cannot be read."""


class ConnectionNotFoundError(AafError):
    """No connection has the given id."""


class RateNotFoundError(AafError):
    """No exchange rate is known for the currency."""


class BackupError(AafError):
    """A backup could not be written, restored or did not match the database."""
