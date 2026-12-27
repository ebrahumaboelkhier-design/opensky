package app.opensky.mobile
import android.app.Activity
import android.os.Bundle
import android.text.InputType
import android.widget.*

class ControlsFixture : Activity() {
    var clicks=0
    lateinit var field:EditText
    lateinit var scroller:ScrollView
    lateinit var body:LinearLayout
    fun button() = Button(this).apply {
        text="Search"
        setOnClickListener { clicks++ }
    }
    override fun onCreate(savedInstanceState:Bundle?) {
        super.onCreate(savedInstanceState)
        body=LinearLayout(this).apply { orientation=LinearLayout.VERTICAL }
        body.addView(button())
        field=EditText(this).apply {
            hint="Note"
            inputType=InputType.TYPE_CLASS_TEXT
            showSoftInputOnFocus=false
        }
        body.addView(field)
        scroller=ScrollView(this)
        scroller.addView(TextView(this).apply {text="Row\n".repeat(200)})
        body.addView(scroller)
        setContentView(body)
        field.requestFocus()
    }
}
