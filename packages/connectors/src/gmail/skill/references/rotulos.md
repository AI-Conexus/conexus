# Rótulos

`rotulos` lists the labels of the mailbox in one answer, with no paging and no input.

- A row has `id` and `name`. A label of the system (`INBOX`, `SENT`, `UNREAD`, `CATEGORY_PROMOTIONS`) has its own name as id; one the person made has an id such as `Label_12` and `type: "user"`.
- `label_ids` of a message hold these ids, so a label's name is read here.
- Counts of messages per label are not asked.
