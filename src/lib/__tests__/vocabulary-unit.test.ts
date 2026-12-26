import assert from "node:assert/strict";
import {
  decodeVocabularyUnit,
  encodeNotesWithUnit,
  isMissingUnitColumn,
  isMissingVocabularyTable,
  stripUnitTag,
} from "../vocabulary";

// 1. Encode & decode with notes
const encoded = encodeNotesWithUnit("/ˈlɒkəl/", "Unit 1: Local Community");
assert.equal(encoded, "[[UNIT:Unit 1: Local Community]] /ˈlɒkəl/");
const decoded = decodeVocabularyUnit({ notes: encoded });
assert.equal(decoded.unit_name, "Unit 1: Local Community");
assert.equal(decoded.notes, "/ˈlɒkəl/");

// 2. Encode & decode with empty notes
const encodedNoNotes = encodeNotesWithUnit("", "Unit 2: City Life");
assert.equal(encodedNoNotes, "[[UNIT:Unit 2: City Life]]");
const decodedNoNotes = decodeVocabularyUnit({ notes: encodedNoNotes });
assert.equal(decodedNoNotes.unit_name, "Unit 2: City Life");
assert.equal(decodedNoNotes.notes, "");

// 3. Re-encoding replaces old unit tag without duplicating
const reencoded = encodeNotesWithUnit(encoded, "Unit 3: Healthy Living");
assert.equal(reencoded, "[[UNIT:Unit 3: Healthy Living]] /ˈlɒkəl/");

// 4. Clearing unit strips tag and preserves user notes
const cleared = encodeNotesWithUnit(encoded, "");
assert.equal(cleared, "/ˈlɒkəl/");
assert.equal(stripUnitTag(encoded), "/ˈlɒkəl/");

// 5. Column value wins over tag if both present, while tag is still stripped from notes
const both = decodeVocabularyUnit({
  unit_name: "Unit 4: Remembering the Past",
  notes: "[[UNIT:Old Unit]] /pɑːst/",
});
assert.equal(both.unit_name, "Unit 4: Remembering the Past");
assert.equal(both.notes, "/pɑːst/");

// 6. Legacy row without unit or tag
const legacy = decodeVocabularyUnit({ notes: "Word family: attract" });
assert.equal(legacy.unit_name, "");
assert.equal(legacy.notes, "Word family: attract");

// 7. Missing column vs missing table detection
assert.equal(
  isMissingUnitColumn({
    code: "42703",
    message: "column vocabulary_items.unit_name does not exist",
  }),
  true
);
assert.equal(
  isMissingUnitColumn({
    code: "PGRST204",
    message: "Could not find the 'unit_name' column of 'vocabulary_items' in the schema cache",
  }),
  true
);
assert.equal(
  isMissingVocabularyTable({
    code: "42703",
    message: "column vocabulary_items.unit_name does not exist",
  }),
  false
);
assert.equal(
  isMissingVocabularyTable({
    code: "PGRST205",
    message: "Could not find the table 'public.vocabulary_items' in the schema cache",
  }),
  true
);

console.log("vocabulary-unit tests passed!");
