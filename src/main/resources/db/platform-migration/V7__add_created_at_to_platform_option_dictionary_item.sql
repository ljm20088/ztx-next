-- Keep platform child rows aligned with the Document Runtime child-row contract.
ALTER TABLE platform.option_dictionary_item
    ADD COLUMN created_at TIMESTAMPTZ NOT NULL DEFAULT now();
