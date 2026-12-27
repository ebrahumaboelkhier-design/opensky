package app.opensky.mobile

import org.junit.Assert.*
import org.junit.Test

class CommandsTest {
    private val commands = Commands(javaClass.getResourceAsStream("/commands.tsv")!!.bufferedReader().readLines())
    @Test fun thirtyPhrases() {
        val english = listOf("Calculator","Settings","Clock","Calendar","Camera","Files","Contacts","Browser","Messages","Phone")
        val arabic = listOf("الحاسبة","الإعدادات","الساعة","التقويم","الكاميرا","الملفات","جهات الاتصال","المتصفح","الرسائل","الهاتف")
        val apps = english.map { Entry(it,it) }
        apps.forEachIndexed { i, app ->
            for (s in listOf("افتح ${arabic[i]}","شغل ${app.label}","open ${app.label}"))
                assertEquals(app, commands.parse(s, apps).matches.single())
        }
    }
    @Test fun neverGuess() {
        val apps = listOf(Entry("a","Calculator"),Entry("b","Calc","الحاسبة"))
        assertEquals(Status.CHOOSE, commands.parse("إفتح   الحَاسبة.",apps).status)
        assertEquals(Status.MISSING, commands.parse("افتح الحاسبة",emptyList()).status)
        assertEquals(Status.MISSING, commands.parse("افتح الحاسبة وبعدين الرسائل",apps).status)
        assertEquals(Status.UNKNOWN, commands.parse("الحاسبة",apps).status)
        assertEquals(Status.STOP, commands.parse("وقف",apps).status)
        assertEquals("b", commands.parse("open calc",apps).matches.single().id)
    }
}
