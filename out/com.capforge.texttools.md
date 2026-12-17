# TextTools

<p>Text tools that work on Android and iOS.</p>

## Events

### Joined(result)

Raised after JoinWords with the joined text.

| Parameter | Type |
|---|---|
| result | text |

## Methods

### Reverse(text)

Returns the text backwards.

| Parameter | Type |
|---|---|
| text | text |

Returns `text`.

### WordCount(text)

Counts the words in the text.

| Parameter | Type |
|---|---|
| text | text |

Returns `number`.

### JoinWords(first, second)

Joins two words with the Separator and raises Joined.

| Parameter | Type |
|---|---|
| first | text |
| second | text |

Returns `text`.

## Properties

### Separator

Text placed between words by JoinWords.

`text`, read-write, designer default ` `.
