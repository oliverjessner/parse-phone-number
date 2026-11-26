# Third-party notices

The numbering-plan metadata in `countries/`, generated data in `data/`, and the
source snapshot in `metadata/upstream/PhoneNumberMetadata.xml` are derived from
Google's libphonenumber project.

Copyright (C) 2009 The Libphonenumber Authors.

Licensed under the Apache License, Version 2.0. The complete license is included
at `metadata/upstream/LICENSE`. The source XML preserves its original notice.

Upstream: https://github.com/google/libphonenumber

Pinned version, commit, source date and SHA-256 checksum are recorded in
`metadata/source.json` and `metadata/manifest.json`.

The metadata was transformed into a JavaScript schema, split into country and
nongeographic plan modules, and supplemented with shared calling-code resolution
records. The parser implementation does not embed libphonenumber's implementation.
