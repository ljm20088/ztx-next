package com.ztx.erp

import com.ztx.erp.runtime.MetadataException
import com.ztx.erp.runtime.MetadataRegistry
import io.vertx.core.json.JsonObject
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

class MetadataDictionaryTest {
    @Test
    fun `Select 字段可引用共享选项字典并保留原始选项值`() {
        val registry = MetadataRegistry.fromAll(
            listOf(
                JsonObject(
                    """
                    {
                      "doctype": "Dictionary Test",
                      "table": "test.dictionary_test",
                      "fields": [
                        {
                          "name": "status",
                          "label": "状态",
                          "type": "Select",
                          "dictionary": "workflow_status",
                          "options": ["Draft", "Submitted"]
                        }
                      ]
                    }
                    """.trimIndent(),
                ),
            ),
        )

        val field = registry.get("Dictionary Test").field("status")!!
        assertEquals("workflow_status", field.dictionary)
        assertEquals(listOf("Draft", "Submitted"), field.options)
    }

    @Test
    fun `dictionary 只允许用于 Select 字段`() {
        assertThrows(MetadataException::class.java) {
            MetadataRegistry.fromAll(
                listOf(
                    JsonObject(
                        """
                        {
                          "doctype": "Invalid Dictionary Test",
                          "table": "test.invalid_dictionary_test",
                          "fields": [
                            {
                              "name": "title",
                              "type": "Text",
                              "dictionary": "workflow_status"
                            }
                          ]
                        }
                        """.trimIndent(),
                    ),
                ),
            )
        }
    }
}
